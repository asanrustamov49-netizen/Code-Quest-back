/**
 * Офлайн-режим AI-наставника: ответы без модели, когда Claude API не настроен или не ответил.
 * Источники — только то, что точно верно: разбор частых ошибок JavaScript, теория урока из БД,
 * короткий словарь базовых тем и простые проверки кода. Готовых решений здесь нет.
 */

/** Частые ошибки JavaScript новичка: шаблон текста ошибки → объяснение. `$1` — имя из сообщения. */
const ERRORS: { pattern: RegExp; explain: (m: RegExpMatchArray) => string }[] = [
  {
    pattern: /ReferenceError:?\s*(\S+) is not defined/i,
    explain: (m) =>
      `ReferenceError: имя «${m[1]}» не объявлено — такой переменной или функции не существует в этом месте кода. Проверь написание (регистр букв важен), объявлено ли оно через let, const или function и не находится ли объявление внутри другой функции или блока { }.`,
  },
  {
    pattern: /Cannot access '([^']+)' before initialization/i,
    explain: (m) =>
      `ReferenceError: к «${m[1]}» обращаются раньше строки, где она объявлена через let или const. Перенеси объявление выше места использования.`,
  },
  {
    pattern: /TypeError:?\s*(\S+) is not a function/i,
    explain: (m) =>
      `TypeError: «${m[1]}» вызывают как функцию со скобками (), но это не функция. Проверь имя: опечатка, другое имя метода (например, у строки нет push) или в переменной лежит не функция.`,
  },
  {
    pattern: /Cannot read propert(?:y|ies) of (undefined|null)(?: \(reading '([^']+)'\))?/i,
    explain: (m) =>
      `TypeError: код берёт свойство${m[2] ? ` «${m[2]}»` : ""} у значения ${m[1]}. Значит, переменная слева от точки пустая: функция ничего не вернула (забыт return), индекс вышел за пределы массива или в объекте нет такого поля. Выведи эту переменную через console.log перед ошибочной строкой.`,
  },
  {
    pattern: /Assignment to constant variable/i,
    explain: () =>
      "TypeError: значение переменной, объявленной через const, пытаются изменить. Если значение должно меняться (счётчик, сумма в цикле) — объяви её через let.",
  },
  {
    pattern: /Identifier '([^']+)' has already been declared/i,
    explain: (m) =>
      `SyntaxError: «${m[1]}» объявлена дважды. Объявляй переменную через let или const один раз, а дальше просто присваивай: ${m[1]} = …`,
  },
  {
    pattern: /is not iterable/i,
    explain: () =>
      "TypeError: цикл for…of (или распаковка) получил не массив и не строку. Проверь, что в переменной действительно массив, а не число, объект или undefined.",
  },
  {
    pattern: /Maximum call stack size exceeded/i,
    explain: () =>
      "RangeError: функция вызывает сама себя бесконечно (рекурсия без условия выхода). Добавь в начало функции условие, при котором она возвращает результат без нового вызова.",
  },
  {
    pattern: /Unexpected end of input|missing \) after argument list|Unexpected token|Invalid or unexpected token|Unexpected identifier/i,
    explain: () =>
      "SyntaxError: код написан с ошибкой и не может даже запуститься. Чаще всего это незакрытая скобка ( ) или { }, пропущенная кавычка у строки или лишний символ. Посчитай открывающие и закрывающие скобки.",
  },
  {
    pattern: /слишком долго|timeout|timed out/i,
    explain: () =>
      "Код выполнялся слишком долго — почти всегда это бесконечный цикл. Проверь, что условие цикла когда-нибудь станет ложным: счётчик меняется (i++) и сравнивается с правильной границей.",
  },
];

/** Объяснение ошибки JavaScript, если текст похож на одну из частых. */
export function explainError(text: string): string | null {
  for (const { pattern, explain } of ERRORS) {
    const match = text.match(pattern);
    if (match) return explain(match);
  }
  return null;
}

/** Простые проверки кода: только то, что почти всегда — ошибка новичка. */
export function reviewCode(code: string): string[] {
  const notes: string[] = [];
  const hasFunction = /\bfunction\b|=>/.test(code);
  if (hasFunction && !/\breturn\b/.test(code) && !/=>\s*[^{\s]/.test(code)) {
    notes.push(
      /console\.log/.test(code)
        ? "Функция печатает результат через console.log, но не возвращает его. Тесты проверяют то, что функция возвращает, — нужен return."
        : "В функции нет return — она вернёт undefined. Результат нужно вернуть через return.",
    );
  }
  if (/\bif\s*\([^=!<>()]*[^=!<>]=[^=][^)]*\)/.test(code)) {
    notes.push("В условии if стоит один знак =, это присваивание. Для сравнения используй ===.");
  }
  const count = (re: RegExp) => (code.match(re) ?? []).length;
  if (count(/\(/g) !== count(/\)/g) || count(/\{/g) !== count(/\}/g) || count(/\[/g) !== count(/\]/g)) {
    notes.push("Количество открывающих и закрывающих скобок не совпадает — проверь, все ли ( ), { } и [ ] закрыты.");
  }
  return notes;
}

/** Базовые темы курса. `keys` — начала слов (без окончаний), по которым тема узнаётся в вопросе. */
const TOPICS: { keys: string[]; text: string }[] = [
  {
    keys: ["перемен", "let", "const", "var"],
    text: "Переменная — это именованная «коробка» для значения. let — значение можно менять, const — нельзя переприсвоить. Пример: let count = 0; count = count + 1;",
  },
  {
    keys: ["тип", "строк", "числ", "string", "number", "boolean", "typeof"],
    text: "Основные типы: число (5, 3.14), строка (\"текст\"), логическое значение (true/false), а также undefined и null. Узнать тип можно через typeof. Осторожно: \"2\" + 2 даёт строку \"22\", а не 4.",
  },
  {
    keys: ["услов", "if", "else", "сравнен"],
    text: "Условие if выполняет код, только если выражение в скобках истинно; else — иначе. Сравнивай через === и !==: они не превращают типы. Пример: if (age >= 18) { … } else { … }",
  },
  {
    keys: ["цикл", "for", "while", "повтор", "перебр"],
    text: "Цикл повторяет код. for (let i = 0; i < 5; i++) { … } — выполнится 5 раз; while (условие) { … } — пока условие истинно. Следи, чтобы условие когда-нибудь стало ложным, иначе цикл будет бесконечным. Перебрать массив удобно через for (const x of arr).",
  },
  {
    keys: ["функц", "function", "параметр", "аргумент", "вызов", "вызыв"],
    text: "Функция — именованный кусок кода, который можно вызывать много раз. function sum(a, b) { return a + b; } — a и b параметры, sum(1, 2) — вызов с аргументами. Результат возвращают через return.",
  },
  {
    keys: ["return", "возвращ", "вернут", "верни"],
    text: "return завершает функцию и отдаёт значение туда, где её вызвали. console.log только печатает на экран и ничего не возвращает — тесты проверяют именно return.",
  },
  {
    keys: ["массив", "array", "push", "length", "индекс", "элемент"],
    text: "Массив — упорядоченный список значений: const nums = [1, 2, 3]. Индексы начинаются с 0: nums[0] — первый элемент, nums.length — количество. Добавить в конец — nums.push(4).",
  },
  {
    keys: ["объект", "object", "свойств", "ключ"],
    text: "Объект хранит данные парами «ключ: значение»: const user = { name: \"Аня\", age: 20 }. Чтение — user.name, запись — user.age = 21.",
  },
  {
    keys: ["console", "вывод", "печат", "лог"],
    text: "console.log(значение) печатает значение в консоль — удобно, чтобы посмотреть, что лежит в переменной на каждом шаге. Каждый вызов выводит отдельную строку.",
  },
  {
    keys: ["ошибк", "error", "отлад", "debug", "баг"],
    text: "Как искать ошибку: прочитай текст ошибки (в нём тип и строка), выведи промежуточные значения через console.log и выполни код мысленно на входных данных из открытого теста — сравни с ожидаемым результатом.",
  },
];

/** Слова запроса без коротких служебных: по ним ищутся тема и абзац теории. */
function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-zа-яё]+/g) ?? []).filter((w) => w.length >= 2);
}

/** Слова совпадают по началу (первые 5 букв) — грубая замена стеммингу для русского. */
function sameStem(a: string, b: string): boolean {
  const n = Math.min(5, a.length, b.length);
  return n >= 3 && a.slice(0, n) === b.slice(0, n);
}

function findTopics(question: string): string[] {
  const q = words(question);
  return TOPICS.filter((t) => t.keys.some((k) => q.some((w) => w.startsWith(k) || sameStem(w, k)))).map((t) => t.text);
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
  lesson?: { title: string; contentMd: string };
};

const FALLBACK_TAIL =
  "Сейчас наставник работает в упрощённом режиме и отвечает по теории курса. Задай вопрос про конкретную тему (переменные, условия, циклы, функции, массивы) или пришли текст ошибки — разберу её.";

/** Ответ без модели: разбор ошибки + проверки кода + теория урока + словарь тем. Всегда непустой. */
export function offlineAnswer(input: OfflineInput): string {
  const parts: string[] = [];
  const errorText = [input.error, input.question].filter(Boolean).join("\n");
  const error = errorText ? explainError(errorText) : null;
  if (error) parts.push(error);
  if (input.code) parts.push(...reviewCode(input.code));
  if (input.lesson) {
    const section = findInLesson(input.lesson.contentMd, input.question);
    if (section) parts.push(`Из теории урока «${input.lesson.title}»:\n${section}`);
  }
  if (input.question) parts.push(...findTopics(input.question).slice(0, 2));
  if (parts.length === 0) parts.push(FALLBACK_TAIL);
  return parts.join("\n\n");
}
