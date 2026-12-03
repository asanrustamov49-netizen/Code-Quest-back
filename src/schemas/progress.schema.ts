import { z } from "zod";
import { contentIdNumber, contentIdString } from "./params.schema";

export const progressQuerySchema = z.object({ courseId: contentIdString.optional() });

export type ProgressQuery = z.infer<typeof progressQuerySchema>;

export const lessonCompleteBodySchema = z.object({ lessonId: contentIdNumber });

export type LessonCompleteBody = z.infer<typeof lessonCompleteBodySchema>;
