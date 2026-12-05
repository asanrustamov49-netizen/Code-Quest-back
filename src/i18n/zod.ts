import { z } from "zod";
import { AppError } from "../utils/AppError";
import { pick, type Locale } from "./locale";
import { MSG, zodMessageText } from "./messages";

type ErrorMap = z.core.$ZodErrorMap;
type Issue = Parameters<ErrorMap>[0];

/**
 * Кыргызская локаль zod: в zod 4 её нет. Покрывает те же случаи, что `z.locales.ru()`.
 * Формулировки короткие и без канцелярита: их читает ученик в форме.
 */
function kyrgyzErrorMap(): ErrorMap {
  const units: Record<string, string> = { string: "белги", array: "элемент", set: "элемент", map: "элемент", file: "байт" };
  const types: Record<string, string> = {
    string: "сап (string)",
    number: "сан (number)",
    boolean: "логикалык маани (boolean)",
    array: "массив",
    object: "объект",
    undefined: "маани жок (undefined)",
    null: "null",
    nan: "NaN",
    bigint: "bigint",
  };
  const formats: Record<string, string> = {
    email: "email дареги",
    url: "URL",
    uuid: "UUID",
    datetime: "ISO дата жана убакыт",
    date: "ISO дата",
    time: "ISO убакыт",
    regex: "маани",
  };
  const typeName = (name: string) => types[name] ?? name;

  return (issue: Issue) => {
    switch (issue.code) {
      case "invalid_type": {
        const received = z.core.util.parsedType(issue.input);
        return `Туура эмес маани: ${typeName(issue.expected)} күтүлгөн, ${typeName(received)} келди`;
      }
      case "invalid_value":
        if (issue.values.length === 1) return `Туура эмес маани: ${z.core.util.stringifyPrimitive(issue.values[0])} күтүлгөн`;
        return `Туура эмес вариант: булардын бири күтүлгөн — ${z.core.util.joinValues(issue.values, "|")}`;
      case "too_big": {
        const sign = issue.inclusive ? "<=" : "<";
        const unit = units[issue.origin ?? ""];
        return unit
          ? `Өтө чоң: ${sign}${issue.maximum.toString()} ${unit} болушу керек`
          : `Өтө чоң: маани ${sign}${issue.maximum.toString()} болушу керек`;
      }
      case "too_small": {
        const sign = issue.inclusive ? ">=" : ">";
        const unit = units[issue.origin ?? ""];
        return unit
          ? `Өтө кичине: ${sign}${issue.minimum.toString()} ${unit} болушу керек`
          : `Өтө кичине: маани ${sign}${issue.minimum.toString()} болушу керек`;
      }
      case "invalid_format": {
        if (issue.format === "starts_with") return `Туура эмес сап: "${issue.prefix}" менен башталышы керек`;
        if (issue.format === "ends_with") return `Туура эмес сап: "${issue.suffix}" менен бүтүшү керек`;
        if (issue.format === "includes") return `Туура эмес сап: "${issue.includes}" камтышы керек`;
        if (issue.format === "regex") return `Туура эмес сап: ${issue.pattern} үлгүсүнө дал келиши керек`;
        return `Туура эмес ${formats[issue.format] ?? issue.format}`;
      }
      case "not_multiple_of":
        return `Туура эмес сан: ${issue.divisor} санына эселүү болушу керек`;
      case "unrecognized_keys":
        return `Белгисиз ачкыч: ${z.core.util.joinValues(issue.keys, ", ")}`;
      case "invalid_key":
        return "Объектте туура эмес ачкыч";
      case "invalid_element":
        return "Туура эмес элемент";
      default:
        return "Туура эмес маалымат";
    }
  };
}

const ERROR_MAPS: Record<Locale, ErrorMap> = {
  ru: z.locales.ru().localeError,
  en: z.locales.en().localeError,
  ky: kyrgyzErrorMap(),
};

/**
 * Параметры `safeParse` для языка запроса. Глобальная локаль (`config/zod.ts`, `ru`) остаётся —
 * на ней сообщения `env.ts`; эта карта действует только на один разбор.
 */
export function zodParseOptions(locale: Locale): { error: ErrorMap } {
  return { error: ERROR_MAPS[locale] };
}

/** Сообщение zod на языке запроса: ключ из схемы (`zodMessage`) переводится, остальное уже дала локаль. */
export function issueMessage(message: string, locale: Locale): string {
  const localized = zodMessageText(message);
  return localized ? pick(localized, locale) : message;
}

/** `400 VALIDATION_ERROR` из ошибок zod: `path` с префиксом части запроса (`body.answer.index`). */
export function validationError(
  prefix: readonly string[],
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
  locale: Locale,
): AppError {
  const details: { path: string; message: string }[] = issues.map((issue) => ({
    path: [...prefix, ...issue.path].map(String).join("."),
    message: issueMessage(issue.message, locale),
  }));
  return new AppError(400, "VALIDATION_ERROR", MSG.validation, details);
}

