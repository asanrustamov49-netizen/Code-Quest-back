import { z } from "zod";

/** `GET /admin/users?limit&offset` — страница списка (limit 1…100, по умолчанию 50). */
export const adminUsersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

/** `PATCH /admin/courses/:id` — `{ "published": true | false }`. */
export const adminCourseBodySchema = z.object({ published: z.boolean() }).strict();

export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export type AdminCourseBody = z.infer<typeof adminCourseBodySchema>;
