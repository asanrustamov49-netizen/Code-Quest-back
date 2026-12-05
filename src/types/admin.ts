import type { UserRole } from "./auth";

/** Ответы `/admin/*` (MVP админки, миграция 012). */
export type AdminOverview = {
  users: { total: number; admins: number; newLast7Days: number; activeToday: number };
  courses: { total: number; published: number; drafts: number };
  lessons: number;
  submissions: number;
};

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
  xp: number;
  level: number;
  lastActiveDate: string | null;
};

export type AdminCourse = {
  id: number;
  slug: string;
  title: string;
  level: string;
  status: "draft" | "published";
  modules: number;
  lessons: number;
};
