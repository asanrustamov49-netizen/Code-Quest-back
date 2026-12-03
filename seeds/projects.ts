import type { ProjectSeed } from "./types";

/** Мини-проекты из ТЗ (3.8): Quiz Game, To-Do, Expense Tracker — логика в виде функций с тестами. */
export const projects: ProjectSeed[] = [
  {
    slug: "quiz-game",
    title: "Quiz Game",
    description:
      "Логика викторины: проверка ответа без учёта регистра и пробелов, процент правильных ответов и итоговое сообщение.",
    level: "beginner",
    requiredModuleSlug: "js-conditions",
    checklist: [
      "checkAnswer(correct, given) сравнивает ответы без учёта регистра и пробелов по краям",
      "scorePercent(correct, total) возвращает округлённый процент, при total = 0 — 0",
      'resultMessage(percent): от 80 — "Отлично!", от 50 — "Неплохо!", иначе "Попробуй ещё раз"',
    ],
    starterCode:
      "function checkAnswer(correct, given) {\n  // Ваш код\n}\n\nfunction scorePercent(correct, total) {\n  // Ваш код\n}\n\nfunction resultMessage(percent) {\n  // Ваш код\n}\n",
    tests: [
      { name: "ответ без учёта регистра и пробелов", call: 'checkAnswer("Paris", "  paris ")', expected: true },
      { name: "неверный ответ", call: 'checkAnswer("Paris", "London")', expected: false },
      { name: "7 из 10 → 70%", call: "scorePercent(7, 10)", expected: 70 },
      { name: "2 из 3 → 67%", call: "scorePercent(2, 3)", expected: 67 },
      { name: "0 вопросов → 0%", call: "scorePercent(0, 0)", expected: 0 },
      { name: "85% → Отлично!", call: "resultMessage(85)", expected: "Отлично!" },
      { name: "50% → Неплохо!", call: "resultMessage(50)", expected: "Неплохо!" },
      { name: "20% → Попробуй ещё раз", call: "resultMessage(20)", expected: "Попробуй ещё раз" },
    ],
    solution: [
      "function checkAnswer(correct, given) {",
      "  return correct.trim().toLowerCase() === given.trim().toLowerCase();",
      "}",
      "function scorePercent(correct, total) {",
      "  if (total === 0) return 0;",
      "  return Math.round((correct / total) * 100);",
      "}",
      "function resultMessage(percent) {",
      '  if (percent >= 80) return "Отлично!";',
      '  if (percent >= 50) return "Неплохо!";',
      '  return "Попробуй ещё раз";',
      "}",
    ].join("\n"),
    xpReward: 50,
  },
  {
    slug: "todo-list",
    title: "To-Do List",
    description:
      "Логика списка дел: задача — объект { title, done }. Функции не меняют исходный массив, а возвращают новый.",
    level: "beginner",
    requiredModuleSlug: "js-functions-arrays",
    checklist: [
      "addTask(tasks, title) добавляет { title, done: false }; пустое или из пробелов название не добавляется",
      "completeTask(tasks, index) отмечает задачу выполненной",
      "countActive(tasks) считает невыполненные задачи",
      "Исходный массив не изменяется",
    ],
    starterCode:
      "function addTask(tasks, title) {\n  // Ваш код\n}\n\nfunction completeTask(tasks, index) {\n  // Ваш код\n}\n\nfunction countActive(tasks) {\n  // Ваш код\n}\n",
    tests: [
      {
        name: "добавление задачи",
        call: 'addTask([], "Купить хлеб")',
        expected: [{ title: "Купить хлеб", done: false }],
      },
      { name: "пустое название не добавляется", call: 'addTask([], "   ")', expected: [] },
      {
        name: "отметка о выполнении",
        call: 'completeTask([{ title: "A", done: false }, { title: "B", done: false }], 1)',
        expected: [
          { title: "A", done: false },
          { title: "B", done: true },
        ],
      },
      {
        name: "подсчёт активных",
        call: 'countActive([{ title: "A", done: true }, { title: "B", done: false }, { title: "C", done: false }])',
        expected: 2,
      },
      {
        name: "исходный массив не меняется",
        call: '(() => { const tasks = []; addTask(tasks, "X"); return tasks.length; })()',
        expected: 0,
      },
    ],
    solution: [
      "function addTask(tasks, title) {",
      "  if (title.trim() === '') return tasks;",
      "  return [...tasks, { title, done: false }];",
      "}",
      "function completeTask(tasks, index) {",
      "  return tasks.map((task, i) => (i === index ? { ...task, done: true } : task));",
      "}",
      "function countActive(tasks) {",
      "  return tasks.filter((task) => !task.done).length;",
      "}",
    ].join("\n"),
    xpReward: 50,
  },
  {
    slug: "expense-tracker",
    title: "Expense Tracker",
    description: "Учёт расходов: расход — объект { title, amount, category }. Итоги и фильтр по категории.",
    level: "beginner",
    requiredModuleSlug: "js-functions-arrays",
    checklist: [
      "totalExpenses(expenses) возвращает сумму amount",
      "byCategory(expenses, category) возвращает расходы одной категории",
      "biggestExpense(expenses) возвращает самый крупный расход или null для пустого списка",
    ],
    starterCode:
      "function totalExpenses(expenses) {\n  // Ваш код\n}\n\nfunction byCategory(expenses, category) {\n  // Ваш код\n}\n\nfunction biggestExpense(expenses) {\n  // Ваш код\n}\n",
    tests: [
      {
        name: "сумма расходов",
        call: 'totalExpenses([{ title: "Кофе", amount: 150, category: "еда" }, { title: "Метро", amount: 50, category: "транспорт" }])',
        expected: 200,
      },
      { name: "пустой список → 0", call: "totalExpenses([])", expected: 0 },
      {
        name: "фильтр по категории",
        call: 'byCategory([{ title: "Кофе", amount: 150, category: "еда" }, { title: "Метро", amount: 50, category: "транспорт" }], "еда")',
        expected: [{ title: "Кофе", amount: 150, category: "еда" }],
      },
      {
        name: "самый крупный расход",
        call: 'biggestExpense([{ title: "Кофе", amount: 150, category: "еда" }, { title: "Книга", amount: 900, category: "учёба" }])',
        expected: { title: "Книга", amount: 900, category: "учёба" },
      },
      { name: "пустой список → null", call: "biggestExpense([])", expected: null },
    ],
    solution: [
      "function totalExpenses(expenses) {",
      "  return expenses.reduce((sum, e) => sum + e.amount, 0);",
      "}",
      "function byCategory(expenses, category) {",
      "  return expenses.filter((e) => e.category === category);",
      "}",
      "function biggestExpense(expenses) {",
      "  if (expenses.length === 0) return null;",
      "  return expenses.reduce((max, e) => (e.amount > max.amount ? e : max));",
      "}",
    ].join("\n"),
    xpReward: 50,
  },
];
