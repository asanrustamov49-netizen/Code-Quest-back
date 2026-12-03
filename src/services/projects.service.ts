import type { PoolClient } from "pg";
import type { Db } from "../plugins/db";
import type { Sandbox, TestCase } from "../plugins/sandbox";
import type { Project, ProjectCompleteResult, ProjectDetail, ProjectStatus } from "../types/projects";
import { AppError } from "../utils/AppError";
import { codeFeedback, toPublicTests } from "./checkers/code";
import { runInSandbox } from "./exercises.service";
import { applyReward, type Clock } from "./gamification.service";

export type ProjectsService = ReturnType<typeof createProjectsService>;

type ProjectRow = {
  id: number;
  slug: string;
  title: string;
  description: string;
  level: Project["level"];
  xp_reward: number;
  position: number;
  required_module_id: number | null;
  module_title: string | null;
  /** Все уроки модуля пройдены (или модуля нет). */
  module_done: boolean;
  user_status: "in_progress" | "completed" | null;
  completed_at: Date | null;
};

type ProjectDetailRow = ProjectRow & {
  checklist: unknown;
  starter_code: string;
  tests: TestCase[] | null;
  checklist_state: unknown;
  submitted_code: string | null;
};

/**
 * Проекты со статусом пользователя. Модуль пройден, если в нём нет непройденных уроков.
 * `user_projects` читается только свой (`where user_id`, RLS — второй уровень).
 */
const PROJECT_SELECT = `
  select p.id, p.slug, p.title, p.description, p.level, p.xp_reward, p.position, p.required_module_id,
         m.title as module_title,
         (p.required_module_id is null or not exists (
            select 1 from lessons l
             where l.module_id = p.required_module_id
               and not exists (
                 select 1 from user_progress pr
                  where pr.user_id = $1 and pr.lesson_id = l.id and pr.status = 'completed'))) as module_done,
         up.status as user_status, up.completed_at`;

const PROJECT_FROM = `
    from projects p
    left join modules m on m.id = p.required_module_id
    left join user_projects up on up.project_id = p.id and up.user_id = $1`;

/** Завершённый и начатый проект не закрываются обратно, даже если правила модуля изменятся. */
function projectStatus(row: ProjectRow): ProjectStatus {
  if (row.user_status === "completed") return "completed";
  if (!row.module_done) return "locked";
  return row.user_status === "in_progress" ? "in_progress" : "available";
}

function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    level: row.level,
    xpReward: row.xp_reward,
    position: row.position,
    requiredModule: row.required_module_id === null ? null : { id: row.required_module_id, title: row.module_title ?? "" },
    status: projectStatus(row),
    completedAt: row.completed_at === null ? null : row.completed_at.toISOString(),
  };
}

function checklistItems(checklist: unknown): string[] {
  return Array.isArray(checklist) ? checklist.filter((item): item is string => typeof item === "string") : [];
}

/** Отметки хранятся массивом boolean; любое другое значение (в том числе `{}` по умолчанию) — «ничего не отмечено». */
function checklistDone(state: unknown, index: number): boolean {
  return Array.isArray(state) && state[index] === true;
}

function toProjectDetail(row: ProjectDetailRow): ProjectDetail {
  return {
    ...toProject(row),
    checklist: checklistItems(row.checklist).map((text, index) => ({ text, done: checklistDone(row.checklist_state, index) })),
    starterCode: row.starter_code,
    tests: (row.tests ?? []).filter((t) => !t.hidden).map((t) => ({ name: t.name, call: t.call, expected: t.expected })),
    submittedCode: row.submitted_code,
  };
}

function notFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Проект не найден");
}

function locked(): AppError {
  return new AppError(403, "PROJECT_LOCKED", "Проект пока закрыт: сначала пройдите все уроки модуля");
}

async function loadDetail(client: PoolClient, userId: string, projectId: number): Promise<ProjectDetailRow> {
  const { rows } = await client.query<ProjectDetailRow>(
    `${PROJECT_SELECT}, p.checklist, p.starter_code, p.tests, up.checklist_state, up.submitted_code
     ${PROJECT_FROM}
     where p.id = $2`,
    [userId, projectId],
  );
  const row = rows[0];
  if (!row) throw notFound();
  return row;
}

/** Строка `user_projects` (`in_progress`), если её ещё нет. Права INSERT достаточно: `do nothing`. */
async function ensureStarted(client: PoolClient, userId: string, projectId: number): Promise<void> {
  await client.query(
    `insert into user_projects (user_id, project_id, status, checklist_state)
     values ($1, $2, 'in_progress', '[]'::jsonb)
     on conflict (user_id, project_id) do nothing`,
    [userId, projectId],
  );
}

export function createProjectsService(db: Db, sandbox: Sandbox, clock: Clock) {
  async function listProjects(userId: string): Promise<Project[]> {
    return db.withUserContext(userId, async (client) => {
      const { rows } = await client.query<ProjectRow>(`${PROJECT_SELECT} ${PROJECT_FROM} order by p.position, p.id`, [userId]);
      return rows.map(toProject);
    });
  }

  async function getProject(userId: string, projectId: number): Promise<ProjectDetail> {
    return db.withUserContext(userId, async (client) => toProjectDetail(await loadDetail(client, userId, projectId)));
  }

  async function updateChecklist(userId: string, projectId: number, done: boolean[]): Promise<ProjectDetail> {
    return db.withUserContext(userId, async (client) => {
      const row = await loadDetail(client, userId, projectId);
      if (projectStatus(row) === "locked") throw locked();
      const items = checklistItems(row.checklist).length;
      if (done.length !== items) {
        throw new AppError(400, "VALIDATION_ERROR", "Некорректные данные запроса", [
          { path: "body.done", message: `Ожидается отметка для каждого пункта чек-листа: ${items}` },
        ]);
      }

      await ensureStarted(client, userId, projectId);
      await client.query("update user_projects set checklist_state = $3::jsonb where user_id = $1 and project_id = $2", [
        userId,
        projectId,
        JSON.stringify(done),
      ]);
      return toProjectDetail(await loadDetail(client, userId, projectId));
    });
  }

  /**
   * Как submit кода (B6): (1) проект и доступ — транзакция; (2) тесты в песочнице **вне транзакции**;
   * (3) запись сдачи и начисление — транзакция. Строка `user_projects` блокируется (`FOR UPDATE`)
   * до `user_stats` в applyReward — порядок блокировок тот же, что у уроков.
   */
  async function complete(userId: string, projectId: number, code: string): Promise<ProjectCompleteResult> {
    const project = await db.withUserContext(userId, async (client) => {
      const row = await loadDetail(client, userId, projectId);
      if (projectStatus(row) === "locked") throw locked();
      return row;
    });

    const run = await runInSandbox(sandbox, code, project.tests ?? []);
    const passed = run.status === "passed";

    const { projectCompleted, reward } = await db.withUserContext(userId, async (client) => {
      await ensureStarted(client, userId, projectId);
      const { rows } = await client.query<{ status: string }>(
        "select status from user_projects where user_id = $1 and project_id = $2 for update",
        [userId, projectId],
      );
      const wasCompleted = rows[0]?.status === "completed";
      const now = clock();

      if (passed) {
        await client.query(
          `update user_projects
              set status = 'completed', submitted_code = $3, completed_at = coalesce(completed_at, $4)
            where user_id = $1 and project_id = $2`,
          [userId, projectId, code, now],
        );
        const reward = await applyReward(client, userId, now, {
          project: { id: projectId, xpReward: project.xp_reward },
          activity: true,
        });
        return { projectCompleted: !wasCompleted, reward };
      }

      // Неуспешная сдача завершённого проекта не затирает рабочий код в портфолио.
      if (!wasCompleted) {
        await client.query("update user_projects set submitted_code = $3 where user_id = $1 and project_id = $2", [userId, projectId, code]);
      }
      return { projectCompleted: false, reward: { xpAwarded: 0, levelUp: false, newAchievements: [] } };
    });

    return {
      status: run.status,
      passed,
      feedback: codeFeedback(run),
      tests: toPublicTests(run),
      output: run.output,
      projectCompleted,
      ...reward,
    };
  }

  return { listProjects, getProject, updateChecklist, complete };
}
