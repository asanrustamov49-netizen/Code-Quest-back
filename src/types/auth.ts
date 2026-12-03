/** Пользователь, установленный `requireAuth` по валидному токену. */
export type AuthUser = { id: string };

export type PublicUser = { id: string; email: string; name: string; createdAt: string };

export type UserProfile = { avatar: string | null; locale: string; timezone: string; dailyGoalXp: number };

export type UserStats = {
  xp: number;
  level: number;
  streakCurrent: number;
  streakBest: number;
  /** YYYY-MM-DD или null. */
  lastActiveDate: string | null;
};

export type Me = { user: PublicUser; profile: UserProfile; stats: UserStats };

export type AuthResult = { token: string; user: PublicUser };
