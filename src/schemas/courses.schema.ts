import { idParamsSchema, type IdParams } from "./params.schema";

/** `:id` курса — общий формат id контента. */
export const courseIdParamsSchema = idParamsSchema;

export type CourseIdParams = IdParams;
