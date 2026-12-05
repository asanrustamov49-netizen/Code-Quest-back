import { MAX_PASSWORD_BYTES } from "../plugins/password";
import type { Localized } from "./locale";

/**
 * Сообщения ошибок API на трёх языках (`error.message`, `details[].message`).
 * Код ошибки (`error.code`) не переводится — на него опирается клиент.
 */
export const MSG = {
  unauthorized: {
    ru: "Требуется авторизация",
    ky: "Авторизация талап кылынат: аккаунтка кириңиз",
    en: "Authentication required",
  },
  forbidden: {
    ru: "Недостаточно прав: раздел только для администраторов",
    ky: "Укук жетишсиз: бул бөлүм администраторлор үчүн гана",
    en: "Not allowed: this section is for administrators only",
  },
  invalidCredentials: {
    ru: "Неверный email или пароль",
    ky: "Email же сырсөз туура эмес",
    en: "Invalid email or password",
  },
  emailTaken: {
    ru: "Пользователь с таким email уже зарегистрирован",
    ky: "Бул email менен колдонуучу мурун катталган",
    en: "A user with this email is already registered",
  },
  courseNotFound: { ru: "Курс не найден", ky: "Курс табылган жок", en: "Course not found" },
  lessonNotFound: { ru: "Урок не найден", ky: "Сабак табылган жок", en: "Lesson not found" },
  exerciseNotFound: { ru: "Задание не найдено", ky: "Тапшырма табылган жок", en: "Exercise not found" },
  projectNotFound: { ru: "Проект не найден", ky: "Долбоор табылган жок", en: "Project not found" },
  lessonLocked: {
    ru: "Урок пока закрыт: сначала пройдите предыдущий",
    ky: "Сабак азырынча жабык: адегенде мурунку сабакты бүтүрүңүз",
    en: "This lesson is locked: complete the previous one first",
  },
  lessonHasExercises: {
    ru: "Этот урок завершается решением его заданий",
    ky: "Бул сабак анын тапшырмаларын чечкенде бүтөт",
    en: "This lesson is completed by solving its exercises",
  },
  projectLocked: {
    ru: "Проект пока закрыт: сначала пройдите все уроки модуля",
    ky: "Долбоор азырынча жабык: адегенде модулдун бардык сабактарын бүтүрүңүз",
    en: "This project is locked: complete all lessons of the module first",
  },
  reviewArenaOnly: {
    ru: "Разбор есть только у задач Code Arena",
    ky: "Талдоо Code Arena тапшырмаларында гана бар",
    en: "Reviews are available only for Code Arena tasks",
  },
  mentorDisabled: {
    ru: "В Code Arena подсказки AI-наставника недоступны — решите задачу самостоятельно",
    ky: "Code Arena'да AI-устаттын жардамы жок — тапшырманы өз алдыңча чечиңиз",
    en: "AI mentor hints are not available in Code Arena — solve the task on your own",
  },
  sandboxBusy: {
    ru: "Сейчас проверяется много решений. Попробуйте через несколько секунд.",
    ky: "Азыр көп чечим текшерилип жатат. Бир нече секунддан кийин кайра аракет кылыңыз.",
    en: "Too many solutions are being checked right now. Try again in a few seconds.",
  },
  validation: {
    ru: "Некорректные данные запроса",
    ky: "Сурамдагы маалымат туура эмес",
    en: "Invalid request data",
  },
  invalidJson: {
    ru: "Тело запроса — некорректный JSON",
    ky: "Сурамдын денеси туура эмес JSON",
    en: "Request body is not valid JSON",
  },
  payloadTooLarge: {
    ru: "Тело запроса слишком большое",
    ky: "Сурамдын денеси өтө чоң",
    en: "Request body is too large",
  },
  internal: { ru: "Внутренняя ошибка сервера", ky: "Сервердин ички катасы", en: "Internal server error" },
  dbUnavailable: { ru: "База данных недоступна", ky: "Маалымат базасы жеткиликсиз", en: "Database is unavailable" },
  rateLimited: {
    ru: "Слишком много попыток. Повторите через минуту",
    ky: "Аракет өтө көп болду. Бир мүнөттөн кийин кайталаңыз",
    en: "Too many attempts. Try again in a minute",
  },
  mentorRateLimited: {
    ru: "Слишком много запросов к AI-наставнику. Повторите через минуту",
    ky: "AI-устатка суроо өтө көп болду. Бир мүнөттөн кийин кайталаңыз",
    en: "Too many requests to the AI mentor. Try again in a minute",
  },
} satisfies Record<string, Localized>;

export function routeNotFound(method: string, path: string): Localized {
  return {
    ru: `Маршрут ${method} ${path} не найден`,
    ky: `${method} ${path} маршруту табылган жок`,
    en: `Route ${method} ${path} not found`,
  };
}

export function reviewLocked(attempts: number): Localized {
  return {
    ru: `Разбор откроется после решения задачи или ${attempts} попыток`,
    ky: `Талдоо тапшырманы чечкенден же ${attempts} аракеттен кийин ачылат`,
    en: `The review opens after you solve the task or make ${attempts} attempts`,
  };
}

export function checklistLength(items: number): Localized {
  return {
    ru: `Ожидается отметка для каждого пункта чек-листа: ${items}`,
    ky: `Чек-листтин ар бир пункту үчүн белги керек: ${items}`,
    en: `Expected a mark for each checklist item: ${items}`,
  };
}

/**
 * Собственные сообщения zod-схем. В схеме пишется ключ (`zodMessage("…")`), а `validate`
 * переводит его на язык запроса: сообщение, заданное в схеме, zod ставит выше локали.
 */
export const ZOD_MESSAGES = {
  passwordTooLong: {
    ru: `Пароль слишком длинный: не больше ${MAX_PASSWORD_BYTES} байт (около 36 символов кириллицы или 72 латиницы)`,
    ky: `Сырсөз өтө узун: ${MAX_PASSWORD_BYTES} байттан ашпашы керек (кириллица менен 36дай, латын тамгасы менен 72 белги)`,
    en: `Password is too long: at most ${MAX_PASSWORD_BYTES} bytes (about 36 Cyrillic or 72 Latin characters)`,
  },
  unknownTimezone: {
    ru: "Неизвестный часовой пояс (нужен IANA, например Asia/Bishkek)",
    ky: "Белгисиз саат алкагы (IANA аталышы керек, мисалы Asia/Bishkek)",
    en: "Unknown time zone (an IANA name is required, e.g. Asia/Bishkek)",
  },
  profileFieldRequired: {
    ru: "Укажите хотя бы одно поле: name, avatar, timezone, dailyGoalXp или locale",
    ky: "Жок дегенде бир талааны көрсөтүңүз: name, avatar, timezone, dailyGoalXp же locale",
    en: "Provide at least one field: name, avatar, timezone, dailyGoalXp or locale",
  },
  answerObject: {
    ru: "Ожидается объект с ответом",
    ky: "Жооп жазылган объект күтүлөт",
    en: "Expected an object with the answer",
  },
  explainFieldRequired: {
    ru: "Укажите хотя бы одно поле: lessonId, topic или code",
    ky: "Жок дегенде бир талааны көрсөтүңүз: lessonId, topic же code",
    en: "Provide at least one field: lessonId, topic or code",
  },
  historyAlternate: {
    ru: "История должна начинаться с user и чередовать user / assistant",
    ky: "Тарых user менен башталып, user / assistant кезектешип турушу керек",
    en: "History must start with user and alternate user / assistant",
  },
  historyLastAssistant: {
    ru: "Последняя реплика истории — ответ assistant: новый вопрос передаётся в message",
    ky: "Тарыхтын акыркы репликасы assistant жообу болушу керек: жаңы суроо message талаасында жөнөтүлөт",
    en: "The last history turn must be an assistant reply: send the new question in message",
  },
  exerciseOrLesson: {
    ru: "Укажите exerciseId или lessonId, не оба: урок задания определяется по нему",
    ky: "exerciseId же lessonId көрсөтүңүз, экөөнү тең эмес: тапшырманын сабагы ошол боюнча аныкталат",
    en: "Provide exerciseId or lessonId, not both: the exercise's lesson is taken from it",
  },
  positiveInteger: {
    ru: "Ожидается целое положительное число",
    ky: "Оң бүтүн сан күтүлөт",
    en: "Expected a positive integer",
  },
} satisfies Record<string, Localized>;

export type ZodMessageKey = keyof typeof ZOD_MESSAGES;

const ZOD_MESSAGE_PREFIX = "i18n:";

/** Ключ сообщения для `message` / `error` в zod-схеме. */
export function zodMessage(key: ZodMessageKey): string {
  return `${ZOD_MESSAGE_PREFIX}${key}`;
}

/** Текст сообщения zod: ключ из `zodMessage` → перевод; иначе сообщение как есть (его уже дала локаль zod). */
export function zodMessageText(message: string): Localized | null {
  if (!message.startsWith(ZOD_MESSAGE_PREFIX)) return null;
  const key = message.slice(ZOD_MESSAGE_PREFIX.length);
  return Object.hasOwn(ZOD_MESSAGES, key) ? ZOD_MESSAGES[key as ZodMessageKey] : null;
}
