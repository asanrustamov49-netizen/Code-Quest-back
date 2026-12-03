import { z } from "zod";
import { MAX_PASSWORD_BYTES, passwordByteLength } from "../plugins/password";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

const name = z.string().trim().min(1).max(100);

const newPassword = z
  .string()
  .min(8)
  .refine((value) => passwordByteLength(value) <= MAX_PASSWORD_BYTES, {
    message: `Пароль слишком длинный: не больше ${MAX_PASSWORD_BYTES} байт (около 36 символов кириллицы или 72 латиницы)`,
  });

/**
 * Вид IANA-имени: каждая часть с заглавной буквы — `UTC`, `Asia/Bishkek`,
 * `America/Argentina/Buenos_Aires`, `Etc/GMT+5`. Смещения (`+05:00`) и `europe/moscow` — нет.
 */
const IANA_NAME = /^[A-Z][A-Za-z_]*(\/[A-Z][A-Za-z0-9_+-]*)*$/;

/**
 * IANA-имя, которое знает Intl. Список `Intl.supportedValuesOf` не подходит:
 * в Node он содержит устаревшие имена (`Asia/Calcutta`, но не `Asia/Kolkata`) и не содержит `UTC`.
 */
function isValidTimeZone(value: string): boolean {
  if (!IANA_NAME.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const timezone = z.string().max(64).refine(isValidTimeZone, { message: "Неизвестный часовой пояс (нужен IANA, например Asia/Bishkek)" });

export const registerBodySchema = z.object({ email, password: newPassword, name });
export type RegisterInput = z.infer<typeof registerBodySchema>;

export const loginBodySchema = z.object({ email, password: z.string().min(1).max(1024) });
export type LoginInput = z.infer<typeof loginBodySchema>;

export const updateMeBodySchema = z
  .object({
    name: name.optional(),
    avatar: z.string().max(200).nullable().optional(),
    timezone: timezone.optional(),
    dailyGoalXp: z.number().int().min(5).max(1000).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Укажите хотя бы одно поле: name, avatar, timezone или dailyGoalXp",
  });
export type UpdateMeInput = z.infer<typeof updateMeBodySchema>;
