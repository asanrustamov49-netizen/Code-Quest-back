import type { ContentTranslation } from "../../types";

/** Code Arena problems (seeds/arena.ts). Test names are code, so they stay the same as in Russian. */
export const arenaEn: ContentTranslation["exercises"] = {
  "arena-fizzbuzz": {
    prompt:
      'Write a function fizzBuzz(n): if n is divisible by both 3 and 5, return "FizzBuzz"; only by 3 — "Fizz"; only by 5 — "Buzz"; otherwise — the number itself as a string.',
    tests: [
      'fizzBuzz(3) = "Fizz"',
      'fizzBuzz(10) = "Buzz"',
      'fizzBuzz(7) = "7"',
      'fizzBuzz(15) = "FizzBuzz"',
      'fizzBuzz(30) = "FizzBuzz"',
    ],
    explanation:
      "The order of checks matters: a number divisible by both 3 and 5 is divisible by 15, and this check must come first, otherwise the “Fizz” branch fires. The remainder operator % gives 0 when a number divides evenly. At the end the number is turned into a string with String(n): the function always returns a string.",
  },
  "arena-palindrome": {
    prompt:
      "Write a function isPalindrome(text): return true if the string reads the same left to right and right to left, ignoring case and spaces, otherwise false.",
    tests: [
      'isPalindrome("level") = true',
      'isPalindrome("hello") = false',
      'isPalindrome("А роза упала на лапу Азора") = true',
      'isPalindrome("Abba") = true',
      'isPalindrome("ab") = false',
    ],
    explanation:
      'First normalize the string: toLowerCase() removes the difference between cases, split(" ").join("") removes spaces. Then compare it with its reversed copy: split("") turns the string into an array of characters, reverse() reverses the array, join("") glues it back. If the strings are equal, it is a palindrome.',
  },
  "arena-max-fix": {
    prompt:
      "The function findMax(numbers) should return the largest number in an array, but for arrays of negative numbers it returns a wrong result. Fix the bug.",
    tests: ["findMax([1, 5, 3]) = 5", "findMax([-4, -2, -9]) = -2", "findMax([7]) = 7", "findMax([-1]) = -1"],
    explanation:
      "The bug is the starting value max = 0. If all numbers are negative, none of them is greater than 0, and the function returns 0, which is not in the array. You need to start from the first element of the array: numbers[0]. Then the comparison only uses real values.",
  },
  "arena-count-vowels": {
    prompt:
      "Write a function countVowels(text): return how many vowels of the English alphabet (a, e, i, o, u) the string contains, ignoring case.",
    tests: [
      'countVowels("hello") = 2',
      'countVowels("sky") = 0',
      'countVowels("") = 0',
      'countVowels("AEIOU") = 5',
      'countVowels("JavaScript") = 3',
    ],
    explanation:
      'Go through the string with a for…of loop — it iterates over characters. To avoid checking upper- and lowercase letters separately, first convert the string to lowercase. The check "aeiou".includes(ch) tells whether the letter is a vowel; increase the counter by 1. For an empty string the loop never runs, so 0 is returned.',
  },
};

export const achievementsEn: ContentTranslation["achievements"] = {
  first_lesson: { title: "First step", description: "Complete your first lesson." },
  first_code: { title: "First code", description: "Solve your first coding task." },
  no_hints_5: { title: "Your own mentor", description: "Solve 5 exercises without AI hints." },
  streak_3: { title: "Three days in a row", description: "Study 3 days in a row." },
  module_done: { title: "Module complete", description: "Complete all lessons of one module." },
  project_done: { title: "First project", description: "Complete your first mini-project." },
};

export const projectsEn: ContentTranslation["projects"] = {
  "quiz-game": {
    title: "Quiz Game",
    description:
      "Quiz logic: checking an answer ignoring case and spaces, the percentage of correct answers and the final message.",
    checklist: [
      "checkAnswer(correct, given) compares answers ignoring case and leading/trailing spaces",
      "scorePercent(correct, total) returns the rounded percentage, and 0 when total = 0",
      'resultMessage(percent): from 80 — "Отлично!", from 50 — "Неплохо!", otherwise "Попробуй ещё раз" (the strings stay in Russian, the tests expect them)',
    ],
    tests: [
      "answer ignoring case and spaces",
      "wrong answer",
      "7 of 10 → 70%",
      "2 of 3 → 67%",
      "0 questions → 0%",
      "85% → Отлично!",
      "50% → Неплохо!",
      "20% → Попробуй ещё раз",
    ],
  },
  "todo-list": {
    title: "To-Do List",
    description:
      "To-do list logic: a task is an object { title, done }. The functions don't change the original array, they return a new one.",
    checklist: [
      "addTask(tasks, title) adds { title, done: false }; an empty or whitespace-only title is not added",
      "completeTask(tasks, index) marks the task as done",
      "countActive(tasks) counts unfinished tasks",
      "The original array is not changed",
    ],
    tests: [
      "adding a task",
      "an empty title is not added",
      "marking a task as done",
      "counting active tasks",
      "the original array is not changed",
    ],
  },
  "expense-tracker": {
    title: "Expense Tracker",
    description: "Expense tracking: an expense is an object { title, amount, category }. Totals and a category filter.",
    checklist: [
      "totalExpenses(expenses) returns the sum of amount",
      "byCategory(expenses, category) returns the expenses of one category",
      "biggestExpense(expenses) returns the largest expense, or null for an empty list",
    ],
    tests: ["sum of expenses", "empty list → 0", "filter by category", "the largest expense", "empty list → null"],
  },
};
