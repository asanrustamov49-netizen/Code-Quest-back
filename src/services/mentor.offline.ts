/**
 * Офлайн-режим AI-наставника: ответы без модели, когда AI не настроен или не ответил.
 * Источники — только то, что точно верно: разбор частых ошибок JavaScript, теория урока из БД,
 * короткий словарь базовых тем и простые проверки кода. Готовых решений здесь нет.
 * Все тексты — на трёх языках (ky / ru / en); ученику на «ты», как и ответы модели.
 */
import type { Locale, Localized } from "../i18n/locale";

type ErrorExplainer = { pattern: RegExp; explain: (m: RegExpMatchArray) => Localized };

/** Частые ошибки JavaScript новичка: шаблон текста ошибки → объяснение. `m[1]` — имя из сообщения. */
const ERRORS: ErrorExplainer[] = [
  {
    pattern: /ReferenceError:?\s*(\S+) is not defined/i,
    explain: (m) => ({
      ru: `ReferenceError: имя «${m[1]}» не объявлено — такой переменной или функции не существует в этом месте кода. Проверь написание (регистр букв важен), объявлено ли оно через let, const или function и не находится ли объявление внутри другой функции или блока { }.`,
      ky: `ReferenceError: «${m[1]}» деген ат жарыяланган эмес — коддун бул жеринде мындай өзгөрмө же функция жок. Жазылышын текшер (чоң-кичине тамга маанилүү): ал let, const же function менен жарыяланганбы, жарыялоо башка функциянын же { } блогунун ичинде калып калган жокпу.`,
      en: `ReferenceError: the name "${m[1]}" is not declared — there is no such variable or function at this point in the code. Check the spelling (letter case matters), whether it is declared with let, const or function, and whether the declaration is hidden inside another function or { } block.`,
    }),
  },
  {
    pattern: /Cannot access '([^']+)' before initialization/i,
    explain: (m) => ({
      ru: `ReferenceError: к «${m[1]}» обращаются раньше строки, где она объявлена через let или const. Перенеси объявление выше места использования.`,
      ky: `ReferenceError: «${m[1]}» let же const менен жарыяланган саптан мурун колдонулуп жатат. Жарыялоону ал колдонулган жерден жогору жылдыр.`,
      en: `ReferenceError: "${m[1]}" is used before the line where it is declared with let or const. Move the declaration above the place where it is used.`,
    }),
  },
  {
    pattern: /TypeError:?\s*(\S+) is not a function/i,
    explain: (m) => ({
      ru: `TypeError: «${m[1]}» вызывают как функцию со скобками (), но это не функция. Проверь имя: опечатка, другое имя метода (например, у строки нет push) или в переменной лежит не функция.`,
      ky: `TypeError: «${m[1]}» () кашаалары менен функция катары чакырылып жатат, бирок ал функция эмес. Атын текшер: ката жазылып калышы мүмкүн, методдун аты башкача болушу мүмкүн (мисалы, сапта push жок) же өзгөрмөдө функция эмес, башка нерсе сакталган.`,
      en: `TypeError: "${m[1]}" is called as a function with (), but it is not a function. Check the name: a typo, a different method name (for example, strings have no push), or the variable holds something other than a function.`,
    }),
  },
  {
    pattern: /Cannot read propert(?:y|ies) of (undefined|null)(?: \(reading '([^']+)'\))?/i,
    explain: (m) => ({
      ru: `TypeError: код берёт свойство${m[2] ? ` «${m[2]}»` : ""} у значения ${m[1]}. Значит, переменная слева от точки пустая: функция ничего не вернула (забыт return), индекс вышел за пределы массива или в объекте нет такого поля. Выведи эту переменную через console.log перед ошибочной строкой.`,
      ky: `TypeError: код ${m[1]} маанисинен${m[2] ? ` «${m[2]}»` : ""} касиетин алууга аракет кылып жатат. Демек, чекиттин сол жагындагы өзгөрмө бош: функция эч нерсе кайтарган жок (return унутулган), индекс массивдин чегинен чыгып кеткен же объектте мындай талаа жок. Ката чыккан саптын алдында ошол өзгөрмөнү console.log менен чыгарып көр.`,
      en: `TypeError: the code reads the property${m[2] ? ` "${m[2]}"` : ""} of ${m[1]}. So the variable left of the dot is empty: a function returned nothing (a forgotten return), the index is outside the array, or the object has no such field. Print that variable with console.log right before the failing line.`,
    }),
  },
  {
    pattern: /Assignment to constant variable/i,
    explain: () => ({
      ru: "TypeError: значение переменной, объявленной через const, пытаются изменить. Если значение должно меняться (счётчик, сумма в цикле) — объяви её через let.",
      ky: "TypeError: const менен жарыяланган өзгөрмөнүн маанисин өзгөртүүгө аракет болуп жатат. Эгер маани өзгөрүшү керек болсо (эсептегич, циклдеги сумма), аны let менен жарыяла.",
      en: "TypeError: the code tries to change a variable declared with const. If the value has to change (a counter, a sum in a loop), declare it with let.",
    }),
  },
  {
    pattern: /Identifier '([^']+)' has already been declared/i,
    explain: (m) => ({
      ru: `SyntaxError: «${m[1]}» объявлена дважды. Объявляй переменную через let или const один раз, а дальше просто присваивай: ${m[1]} = …`,
      ky: `SyntaxError: «${m[1]}» эки жолу жарыяланган. Өзгөрмөнү let же const менен бир гана жолу жарыяла, андан ары жөн гана жаңы маани бер: ${m[1]} = …`,
      en: `SyntaxError: "${m[1]}" is declared twice. Declare a variable with let or const only once, then just assign to it: ${m[1]} = …`,
    }),
  },
  {
    pattern: /is not iterable/i,
    explain: () => ({
      ru: "TypeError: цикл for…of (или распаковка) получил не массив и не строку. Проверь, что в переменной действительно массив, а не число, объект или undefined.",
      ky: "TypeError: for…of цикли (же ажыратуу) массив да, сап да эмес маани алды. Өзгөрмөдө чын эле массив турганын текшер: сан, объект же undefined эмеспи?",
      en: "TypeError: a for…of loop (or destructuring) got something that is not an array or a string. Check that the variable really holds an array, not a number, an object or undefined.",
    }),
  },
  {
    pattern: /Maximum call stack size exceeded/i,
    explain: () => ({
      ru: "RangeError: функция вызывает сама себя бесконечно (рекурсия без условия выхода). Добавь в начало функции условие, при котором она возвращает результат без нового вызова.",
      ky: "RangeError: функция өзүн-өзү токтобой чакыра берет (чыгуу шарты жок рекурсия). Функциянын башына шарт кош: ал аткарылганда функция өзүн кайра чакырбай, натыйжаны кайтарсын.",
      en: "RangeError: the function keeps calling itself forever (recursion without an exit condition). Add a condition at the start of the function that returns a result without calling itself again.",
    }),
  },
  {
    pattern: /Unexpected end of input|missing \) after argument list|Unexpected token|Invalid or unexpected token|Unexpected identifier/i,
    explain: () => ({
      ru: "SyntaxError: код написан с ошибкой и не может даже запуститься. Чаще всего это незакрытая скобка ( ) или { }, пропущенная кавычка у строки или лишний символ. Посчитай открывающие и закрывающие скобки.",
      ky: "SyntaxError: код ката менен жазылган, ошондуктан ишке да кирбейт. Көбүнчө бул жабылбай калган ( ) же { } кашаасы, саптын тырмакчасы түшүп калганы же ашыкча белги. Ачылган жана жабылган кашааларды санап чык.",
      en: "SyntaxError: the code has a typo and cannot even start. Most often it is an unclosed ( ) or { } bracket, a missing quote around a string, or an extra character. Count the opening and closing brackets.",
    }),
  },
  {
    // Текст `feedback` при таймауте песочницы на всех языках (checkers/code.ts) и английский от движка.
    pattern: /слишком долго|өтө узак|too long|timeout|timed out/i,
    explain: () => ({
      ru: "Код выполнялся слишком долго — почти всегда это бесконечный цикл. Проверь, что условие цикла когда-нибудь станет ложным: счётчик меняется (i++) и сравнивается с правильной границей.",
      ky: "Код өтө узак иштеди — дээрлик дайыма бул чексиз цикл. Циклдин шарты качандыр бир кезде жалган болорун текшер: эсептегич өзгөрүп турабы (i++) жана туура чек менен салыштырылып жатабы.",
      en: "The code ran too long — almost always an infinite loop. Check that the loop condition eventually becomes false: the counter changes (i++) and is compared with the right limit.",
    }),
  },
];

/** Объяснение ошибки JavaScript, если текст похож на одну из частых. */
export function explainError(text: string, locale: Locale = "ru"): string | null {
  for (const { pattern, explain } of ERRORS) {
    const match = text.match(pattern);
    if (match) return explain(match)[locale];
  }
  return null;
}

const CODE_NOTES = {
  logInsteadOfReturn: {
    ru: "Функция печатает результат через console.log, но не возвращает его. Тесты проверяют то, что функция возвращает, — нужен return.",
    ky: "Функция натыйжаны console.log менен чыгарат, бирок аны кайтарбайт. Тесттер функция эмнени кайтарарын текшерет — return керек.",
    en: "The function prints the result with console.log but does not return it. Tests check what the function returns — you need return.",
  },
  noReturn: {
    ru: "В функции нет return — она вернёт undefined. Результат нужно вернуть через return.",
    ky: "Функцияда return жок — ал undefined кайтарат. Натыйжаны return аркылуу кайтаруу керек.",
    en: "The function has no return — it returns undefined. Return the result with return.",
  },
  assignInIf: {
    ru: "В условии if стоит один знак =, это присваивание. Для сравнения используй ===.",
    ky: "if шартында бир гана = белгиси турат — бул маани берүү. Салыштыруу үчүн === колдон.",
    en: "The if condition uses a single = — that is assignment. Use === to compare.",
  },
  brackets: {
    ru: "Количество открывающих и закрывающих скобок не совпадает — проверь, все ли ( ), { } и [ ] закрыты.",
    ky: "Ачылган жана жабылган кашаалардын саны дал келбейт — бардык ( ), { } жана [ ] жабылганын текшер.",
    en: "The numbers of opening and closing brackets don't match — check that every ( ), { } and [ ] is closed.",
  },
} satisfies Record<string, Localized>;

/** Простые проверки кода: только то, что почти всегда — ошибка новичка. */
export function reviewCode(code: string, locale: Locale = "ru"): string[] {
  const notes: string[] = [];
  const hasFunction = /\bfunction\b|=>/.test(code);
  if (hasFunction && !/\breturn\b/.test(code) && !/=>\s*[^{\s]/.test(code)) {
    notes.push((/console\.log/.test(code) ? CODE_NOTES.logInsteadOfReturn : CODE_NOTES.noReturn)[locale]);
  }
  if (/\bif\s*\([^=!<>()]*[^=!<>]=[^=][^)]*\)/.test(code)) {
    notes.push(CODE_NOTES.assignInIf[locale]);
  }
  const count = (re: RegExp) => (code.match(re) ?? []).length;
  if (count(/\(/g) !== count(/\)/g) || count(/\{/g) !== count(/\}/g) || count(/\[/g) !== count(/\]/g)) {
    notes.push(CODE_NOTES.brackets[locale]);
  }
  return notes;
}

/**
 * Базовые темы курса. `keys` — начала слов (без окончаний) на всех трёх языках: вопрос узнаётся
 * на любом из них, а ответ — на языке запроса.
 */
const TOPICS: { keys: string[]; text: Localized }[] = [
  {
    keys: ["перемен", "өзгөрм", "variab", "let", "const", "var"],
    text: {
      ru: "Переменная — это именованная «коробка» для значения. let — значение можно менять, const — нельзя переприсвоить. Пример: let count = 0; count = count + 1;",
      ky: "Өзгөрмө (variable) — маани сактала турган, аты бар «куту». let менен жарыяланса, маанини өзгөртүүгө болот, const менен — кайра маани берүүгө болбойт. Мисал: let count = 0; count = count + 1;",
      en: 'A variable is a named "box" for a value. With let the value can change, with const it cannot be reassigned. Example: let count = 0; count = count + 1;',
    },
  },
  {
    keys: ["тип", "строк", "числ", "сап", "сан", "string", "number", "boolean", "typeof", "type"],
    text: {
      ru: 'Основные типы: число (5, 3.14), строка ("текст"), логическое значение (true/false), а также undefined и null. Узнать тип можно через typeof. Осторожно: "2" + 2 даёт строку "22", а не 4.',
      ky: 'Негизги типтер: сан (5, 3.14), сап — текст ("текст"), логикалык маани (true/false), ошондой эле undefined жана null. Типти typeof менен билсе болот. Этият бол: "2" + 2 — 4 эмес, "22" деген сап болот.',
      en: 'Main types: number (5, 3.14), string ("text"), boolean (true/false), plus undefined and null. typeof tells you the type. Careful: "2" + 2 gives the string "22", not 4.',
    },
  },
  {
    keys: ["услов", "сравнен", "шарт", "салыштыр", "condit", "compar", "if", "else"],
    text: {
      ru: "Условие if выполняет код, только если выражение в скобках истинно; else — иначе. Сравнивай через === и !==: они не превращают типы. Пример: if (age >= 18) { … } else { … }",
      ky: "if шарты кашаанын ичиндеги туюнтма чын болгондо гана кодду аткарат, else — болбосо. === жана !== менен салыштыр: алар типтерди өзгөртпөйт. Мисал: if (age >= 18) { … } else { … }",
      en: "An if statement runs code only when the expression in parentheses is true; else runs otherwise. Compare with === and !==: they don't convert types. Example: if (age >= 18) { … } else { … }",
    },
  },
  {
    keys: ["цикл", "повтор", "перебр", "кайтал", "loop", "repeat", "iterat", "for", "while"],
    text: {
      ru: "Цикл повторяет код. for (let i = 0; i < 5; i++) { … } — выполнится 5 раз; while (условие) { … } — пока условие истинно. Следи, чтобы условие когда-нибудь стало ложным, иначе цикл будет бесконечным. Перебрать массив удобно через for (const x of arr).",
      ky: "Цикл кодду кайталайт. for (let i = 0; i < 5; i++) { … } — 5 жолу аткарылат; while (шарт) { … } — шарт чын болуп турганча. Шарт качандыр бир кезде жалган болушун карап тур, болбосо цикл чексиз болуп калат. Массивди for (const x of arr) менен айланып чыгуу ыңгайлуу.",
      en: "A loop repeats code. for (let i = 0; i < 5; i++) { … } runs 5 times; while (condition) { … } runs while the condition is true. Make sure the condition eventually becomes false, or the loop never ends. To go through an array, use for (const x of arr).",
    },
  },
  {
    keys: ["функц", "параметр", "аргумент", "вызов", "вызыв", "чакыр", "function", "param", "argum"],
    text: {
      ru: "Функция — именованный кусок кода, который можно вызывать много раз. function sum(a, b) { return a + b; } — a и b параметры, sum(1, 2) — вызов с аргументами. Результат возвращают через return.",
      ky: "Функция — көп жолу чакырса боло турган, аты бар код бөлүгү. function sum(a, b) { return a + b; } — a жана b параметрлер, sum(1, 2) — аргументтер менен чакыруу. Натыйжа return аркылуу кайтарылат.",
      en: "A function is a named piece of code you can call many times. function sum(a, b) { return a + b; } — a and b are parameters, sum(1, 2) is a call with arguments. The result is returned with return.",
    },
  },
  {
    keys: ["return", "возвращ", "вернут", "верни", "кайтар"],
    text: {
      ru: "return завершает функцию и отдаёт значение туда, где её вызвали. console.log только печатает на экран и ничего не возвращает — тесты проверяют именно return.",
      ky: "return функцияны бүтүрөт жана маанини функция чакырылган жерге берет. console.log болсо экранга гана чыгарат, эч нерсе кайтарбайт — тесттер так ушул return берген маанини текшерет.",
      en: "return ends the function and hands the value back to where it was called. console.log only prints to the screen and returns nothing — tests check exactly what return gives back.",
    },
  },
  {
    keys: ["массив", "индекс", "элемент", "array", "index", "push", "length"],
    text: {
      ru: "Массив — упорядоченный список значений: const nums = [1, 2, 3]. Индексы начинаются с 0: nums[0] — первый элемент, nums.length — количество. Добавить в конец — nums.push(4).",
      ky: "Массив — маанилердин ирети менен турган тизмеси: const nums = [1, 2, 3]. Индекстер 0дөн башталат: nums[0] — биринчи элемент, nums.length — элементтердин саны. Аягына кошуу — nums.push(4).",
      en: "An array is an ordered list of values: const nums = [1, 2, 3]. Indexes start at 0: nums[0] is the first element, nums.length is the count. Add to the end with nums.push(4).",
    },
  },
  {
    keys: ["объект", "свойств", "ключ", "касиет", "ачкыч", "object", "propert", "key"],
    text: {
      ru: 'Объект хранит данные парами «ключ: значение»: const user = { name: "Аня", age: 20 }. Чтение — user.name, запись — user.age = 21.',
      ky: 'Объект маалыматты «ачкыч: маани» түгөйлөрү менен сактайт: const user = { name: "Айбек", age: 20 }. Окуу — user.name, жазуу — user.age = 21.',
      en: 'An object stores data as "key: value" pairs: const user = { name: "Ann", age: 20 }. Read with user.name, write with user.age = 21.',
    },
  },
  {
    keys: ["вывод", "печат", "лог", "чыгар", "консол", "console", "print", "output"],
    text: {
      ru: "console.log(значение) печатает значение в консоль — удобно, чтобы посмотреть, что лежит в переменной на каждом шаге. Каждый вызов выводит отдельную строку.",
      ky: "console.log(маани) маанини консолго чыгарат — ар бир кадамда өзгөрмөдө эмне жатканын көрүү үчүн ыңгайлуу. Ар бир чакыруу өзүнчө сапка чыгат.",
      en: "console.log(value) prints a value to the console — handy for seeing what a variable holds at each step. Each call prints a separate line.",
    },
  },
  {
    keys: ["ошибк", "отлад", "баг", "ката", "error", "debug", "bug", "mistake"],
    text: {
      ru: "Как искать ошибку: прочитай текст ошибки (в нём тип и строка), выведи промежуточные значения через console.log и выполни код мысленно на входных данных из открытого теста — сравни с ожидаемым результатом.",
      ky: "Катаны кантип издөө керек: катанын текстин оку (анда тиби жана сабы көрсөтүлөт), console.log менен аралык маанилерди чыгар жана ачык тесттеги маалымат менен кодду ойдо аткарып көр — күтүлгөн натыйжа менен салыштыр.",
      en: "How to find a bug: read the error text (it has the type and the line), print intermediate values with console.log, and run the code in your head on the input from an open test — compare with the expected result.",
    },
  },
];

/** Слова запроса без коротких служебных: по ним ищутся тема и абзац теории. Любые буквы (в том числе ө, ү, ң). */
function words(text: string): string[] {
  return (text.toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 2);
}

/** Слова совпадают по началу (первые 5 букв) — грубая замена стеммингу для русского и кыргызского. */
function sameStem(a: string, b: string): boolean {
  const n = Math.min(5, a.length, b.length);
  return n >= 3 && a.slice(0, n) === b.slice(0, n);
}

function findTopics(question: string, locale: Locale): string[] {
  const q = words(question);
  return TOPICS.filter((t) => t.keys.some((k) => q.some((w) => w.startsWith(k) || sameStem(w, k)))).map((t) => t.text[locale]);
}

/** Самый подходящий абзац теории урока; без совпадений — начало урока. */
export function findInLesson(contentMd: string, question: string | undefined): string {
  const paragraphs = contentMd
    .split(/\n\s*\n|\n(?=#)/)
    .map((p) => p.replace(/^#+\s*/gm, "").trim())
    .filter((p) => p.length > 0);
  if (paragraphs.length === 0) return "";
  const q = words(question ?? "");
  let best = -1;
  let bestScore = 0;
  paragraphs.forEach((p, i) => {
    const pw = words(p);
    const score = q.filter((w) => pw.some((x) => sameStem(w, x))).length;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  const picked = best >= 0 ? paragraphs.slice(best, best + 2) : paragraphs.slice(0, 2);
  return picked.join("\n\n").slice(0, 1_200);
}

export type OfflineInput = {
  question?: string;
  code?: string;
  error?: string;
  /** Урок уже на языке запроса. */
  lesson?: { title: string; contentMd: string };
};

const FALLBACK_TAIL: Localized = {
  ru: "Сейчас наставник работает в упрощённом режиме и отвечает по теории курса. Задай вопрос про конкретную тему (переменные, условия, циклы, функции, массивы) или пришли текст ошибки — разберу её.",
  ky: "Азыр устат жөнөкөйлөтүлгөн режимде иштеп, курстун теориясы боюнча жооп берет. Белгилүү бир тема боюнча сура (өзгөрмөлөр, шарттар, циклдер, функциялар, массивдер) же катанын текстин жөнөт — талдап берем.",
  en: "The mentor is in simplified mode right now and answers from the course theory. Ask about a specific topic (variables, conditions, loops, functions, arrays) or send the error text — I'll break it down.",
};

const FROM_LESSON: Record<Locale, (title: string) => string> = {
  ru: (title) => `Из теории урока «${title}»:`,
  ky: (title) => `«${title}» сабагынын теориясынан:`,
  en: (title) => `From the lesson "${title}":`,
};

/** Ответ без модели: разбор ошибки + проверки кода + теория урока + словарь тем. Всегда непустой. */
export function offlineAnswer(input: OfflineInput, locale: Locale = "ru"): string {
  const parts: string[] = [];
  const errorText = [input.error, input.question].filter(Boolean).join("\n");
  const error = errorText ? explainError(errorText, locale) : null;
  if (error) parts.push(error);
  if (input.code) parts.push(...reviewCode(input.code, locale));
  if (input.lesson) {
    const section = findInLesson(input.lesson.contentMd, input.question);
    if (section) parts.push(`${FROM_LESSON[locale](input.lesson.title)}\n${section}`);
  }
  if (input.question) parts.push(...findTopics(input.question, locale).slice(0, 2));
  if (parts.length === 0) parts.push(FALLBACK_TAIL[locale]);
  return parts.join("\n\n");
}
