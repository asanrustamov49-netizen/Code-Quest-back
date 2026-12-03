import type { ArenaExerciseSeed } from "./types";

/**
 * Задачи Code Arena (ТЗ 3.9): самостоятельные, без подсказок AI, с открытыми и скрытыми тестами.
 * Вне уроков (`lesson_id = null`). `answer.explanation` — разбор, открывается после решения или 3 попыток.
 */
export const arenaExercises: ArenaExerciseSeed[] = [
  {
    slug: "arena-fizzbuzz",
    type: "code",
    prompt:
      'Напишите функцию fizzBuzz(n): если n делится на 3 и на 5 — верните "FizzBuzz", только на 3 — "Fizz", только на 5 — "Buzz", иначе — само число строкой.',
    starterCode: "function fizzBuzz(n) {\n  // Ваш код\n}\n",
    tests: [
      { name: 'fizzBuzz(3) = "Fizz"', call: "fizzBuzz(3)", expected: "Fizz" },
      { name: 'fizzBuzz(10) = "Buzz"', call: "fizzBuzz(10)", expected: "Buzz" },
      { name: 'fizzBuzz(7) = "7"', call: "fizzBuzz(7)", expected: "7" },
      { name: 'fizzBuzz(15) = "FizzBuzz"', call: "fizzBuzz(15)", expected: "FizzBuzz", hidden: true },
      { name: 'fizzBuzz(30) = "FizzBuzz"', call: "fizzBuzz(30)", expected: "FizzBuzz", hidden: true },
    ],
    answer: {
      solution: [
        "function fizzBuzz(n) {",
        '  if (n % 15 === 0) return "FizzBuzz";',
        '  if (n % 3 === 0) return "Fizz";',
        '  if (n % 5 === 0) return "Buzz";',
        "  return String(n);",
        "}",
      ].join("\n"),
      explanation:
        "Порядок проверок важен: число, которое делится и на 3, и на 5, делится на 15 — эту проверку нужно сделать первой, иначе сработает ветка «Fizz». Остаток от деления % равен 0, когда число делится нацело. В конце число превращается в строку через String(n): функция всегда возвращает строку.",
    },
    xpReward: 15,
  },
  {
    slug: "arena-palindrome",
    type: "code",
    prompt:
      "Напишите функцию isPalindrome(text): верните true, если строка читается одинаково слева направо и справа налево без учёта регистра и пробелов, иначе false.",
    starterCode: "function isPalindrome(text) {\n  // Ваш код\n}\n",
    tests: [
      { name: 'isPalindrome("level") = true', call: 'isPalindrome("level")', expected: true },
      { name: 'isPalindrome("hello") = false', call: 'isPalindrome("hello")', expected: false },
      { name: 'isPalindrome("А роза упала на лапу Азора") = true', call: 'isPalindrome("А роза упала на лапу Азора")', expected: true },
      { name: 'isPalindrome("Abba") = true', call: 'isPalindrome("Abba")', expected: true, hidden: true },
      { name: 'isPalindrome("ab") = false', call: 'isPalindrome("ab")', expected: false, hidden: true },
    ],
    answer: {
      solution: [
        "function isPalindrome(text) {",
        '  const clean = text.toLowerCase().split(" ").join("");',
        '  return clean === clean.split("").reverse().join("");',
        "}",
      ].join("\n"),
      explanation:
        "Сначала строку нормализуем: toLowerCase() убирает разницу регистров, split(\" \").join(\"\") — пробелы. Затем сравниваем её с перевёрнутой: split(\"\") превращает строку в массив символов, reverse() переворачивает массив, join(\"\") собирает обратно. Если строки равны — это палиндром.",
    },
    xpReward: 15,
  },
  {
    slug: "arena-max-fix",
    type: "fix_bug",
    prompt:
      "Функция findMax(numbers) должна возвращать наибольшее число массива, но для массивов из отрицательных чисел возвращает неверный результат. Исправьте ошибку.",
    starterCode:
      "function findMax(numbers) {\n  let max = 0;\n  for (const n of numbers) {\n    if (n > max) max = n;\n  }\n  return max;\n}\n",
    tests: [
      { name: "findMax([1, 5, 3]) = 5", call: "findMax([1, 5, 3])", expected: 5 },
      { name: "findMax([-4, -2, -9]) = -2", call: "findMax([-4, -2, -9])", expected: -2 },
      { name: "findMax([7]) = 7", call: "findMax([7])", expected: 7 },
      { name: "findMax([-1]) = -1", call: "findMax([-1])", expected: -1, hidden: true },
    ],
    answer: {
      solution: [
        "function findMax(numbers) {",
        "  let max = numbers[0];",
        "  for (const n of numbers) {",
        "    if (n > max) max = n;",
        "  }",
        "  return max;",
        "}",
      ].join("\n"),
      explanation:
        "Ошибка — в начальном значении max = 0. Если все числа отрицательные, ни одно не больше 0, и функция возвращает 0, которого в массиве нет. Начинать нужно с первого элемента массива: numbers[0]. Тогда сравнение идёт только с настоящими значениями.",
    },
    xpReward: 15,
  },
  {
    slug: "arena-count-vowels",
    type: "code",
    prompt:
      "Напишите функцию countVowels(text): верните, сколько в строке гласных букв английского алфавита (a, e, i, o, u) без учёта регистра.",
    starterCode: "function countVowels(text) {\n  // Ваш код\n}\n",
    tests: [
      { name: 'countVowels("hello") = 2', call: 'countVowels("hello")', expected: 2 },
      { name: 'countVowels("sky") = 0', call: 'countVowels("sky")', expected: 0 },
      { name: 'countVowels("") = 0', call: 'countVowels("")', expected: 0 },
      { name: 'countVowels("AEIOU") = 5', call: 'countVowels("AEIOU")', expected: 5, hidden: true },
      { name: 'countVowels("JavaScript") = 3', call: 'countVowels("JavaScript")', expected: 3, hidden: true },
    ],
    answer: {
      solution: [
        "function countVowels(text) {",
        "  let count = 0;",
        "  for (const ch of text.toLowerCase()) {",
        '    if ("aeiou".includes(ch)) count++;',
        "  }",
        "  return count;",
        "}",
      ].join("\n"),
      explanation:
        "Идём по строке циклом for…of — он перебирает символы. Чтобы не проверять большие и маленькие буквы отдельно, строку сначала переводим в нижний регистр. Проверка \"aeiou\".includes(ch) отвечает, гласная ли буква; счётчик увеличиваем на 1. Для пустой строки цикл не выполнится ни разу — вернётся 0.",
    },
    xpReward: 15,
  },
];
