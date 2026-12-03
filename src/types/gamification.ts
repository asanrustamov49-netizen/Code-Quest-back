/** Достижение в ответах submit / lesson-complete (`newAchievements`). */
export type AchievementInfo = {
  code: string;
  title: string;
  description: string;
  icon: string;
};

/** Элемент каталога `GET /achievements`. */
export type AchievementItem = AchievementInfo & {
  earned: boolean;
  /** ISO-время получения или `null`. */
  earnedAt: string | null;
};

/** Что начислила одна операция (submit, lesson-complete, сдача проекта). */
export type Reward = {
  xpAwarded: number;
  levelUp: boolean;
  newAchievements: AchievementInfo[];
};

export type Stats = {
  xp: number;
  level: number;
  xpToNextLevel: number;
  /** 0, если серия прервана (последний активный день раньше вчера). */
  streakCurrent: number;
  streakBest: number;
  todayXp: number;
  dailyGoalXp: number;
};
