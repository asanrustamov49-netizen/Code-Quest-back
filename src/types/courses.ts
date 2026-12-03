export type LessonStatus = "completed" | "current" | "locked";

export type CourseSummary = {
  id: number;
  slug: string;
  title: string;
  description: string;
  language: string;
  level: string;
  lessonsCount: number;
  completedLessons: number;
  progressPercent: number;
};

export type LessonMapItem = {
  id: number;
  slug: string;
  title: string;
  position: number;
  xpReward: number;
  status: LessonStatus;
};

export type ModuleMapItem = {
  id: number;
  slug: string;
  title: string;
  description: string;
  position: number;
  lessons: LessonMapItem[];
};

export type CourseDetail = CourseSummary & { modules: ModuleMapItem[] };
