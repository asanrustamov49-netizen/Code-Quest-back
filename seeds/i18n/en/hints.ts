import type { ContentTranslation } from "../../types";

/**
 * English offline hints (seeds/hints.ts): 1 — direction, 2 — more specific, 3 — almost a solution.
 * A hint must not contain the answer: for fill_blank tasks the missing word itself never appears.
 */
export const hintsEn: ContentTranslation["hints"] = {
  // ---------- Module 1. First steps ----------
  "js-hello-choice": [
    "In JavaScript, printing to the console is done through a special object for working with the console. Recall the example from the lesson theory.",
    "print, echo and System.out are commands from other languages (Python, PHP/shell, Java). Look for the option with the word console.",
    "You need the log method of the console object: first the object name, a dot, then the method name and parentheses with the text.",
  ],
  "js-hello-predict": [
    "Each console.log prints one line. Count how many lines the answer will have.",
    "The first line prints the text in quotes as is. The second one has numbers without quotes — JavaScript calculates the expression first.",
    "The answer is two lines: the text from the first console.log and the result of adding 2 + 3.",
  ],
  "js-hello-code": [
    "You need to declare a variable named message. Remember which keywords declare variables.",
    "The value is text, so it must be in quotes. Make sure it matches exactly: the comma, the space, the exclamation mark.",
    "Pattern: a keyword (const or let), the name message, the = sign, a string in quotes and a semicolon.",
  ],
  "js-let-const-concept": [
    "Think about what you can do with a variable after it has been given a value.",
    "Speed and data type have nothing to do with it: const works with any values. The difference is whether you can assign a value again.",
    "Try it in your head: const x = 1; x = 2; — what happens? And with the other keyword?",
  ],
  "js-let-const-fill": [
    "In the second line the value of count changes. Think about which declaration allows that.",
    "const forbids giving a variable a new value, so it won't work here.",
    "You need the keyword for a variable that can be reassigned — it was covered in the lesson right next to const.",
  ],
  "js-let-const-code": [
    "You need three variables: PI_APPROX, radius and area. The names must match the task letter for letter.",
    "PI_APPROX never changes — const fits it. area is calculated from the other two variables, not typed in as a number by hand.",
    "Declare PI_APPROX = 3.14 and radius = 2, and set area to the expression from the task: PI_APPROX * radius * radius.",
  ],
  "js-types-predict": [
    "typeof returns the name of the value's type as a string. Each console.log is a separate output line.",
    "A number without quotes and a number in quotes are different types. true is a separate type too.",
    "Type names are written in English: for numbers, for strings and for logical values. Print three lines in order.",
  ],
  "js-types-choice": [
    "Look at the types: on the left is a string (in quotes), on the right is a number.",
    "If one of the operands of + is a string, JavaScript doesn't add numbers — it glues text together.",
    'The number 3 turns into a string and is attached to the string "5". What text do you get?',
  ],
  "js-types-code": [
    'age is stored as the string "25". First you need to turn it into a number, otherwise + will glue text.',
    "There is a built-in function Number(...) to turn a string into a number. Save the result in ageNumber.",
    "ageNumber = Number(age), and nextYear is ageNumber plus one. Variable names are as in the task.",
  ],
  // ---------- Module 2. Conditions and logic ----------
  "js-if-else-predict": [
    "Compare the value of t with the number in the if condition. Is the condition true or false?",
    "15 > 20 is false, so the if block is skipped.",
    "When the if condition is false, the second block runs. Print the text from it.",
  ],
  "js-if-else-fill": [
    "The second block must run when the if condition was not met.",
    "JavaScript has a separate keyword for “otherwise” that is written between the blocks.",
    "This word goes after the closing } of the if block and before the { of the second block — it was covered in the lesson on conditions.",
  ],
  "js-if-else-code": [
    "The function must return true or false with return, not print it with console.log.",
    "The condition: age 18 or more. Which comparison operator means “greater than or equal to”?",
    "You can do it without if: the result of the comparison age >= 18 is already true or false — just return it.",
  ],
  "js-logic-choice": [
    "Pay attention to the triple equals === and to the types of the values on the left and on the right.",
    "=== compares not only the value but also the type: only values of the same type are considered equal.",
    'On the left is the number 5, on the right is the string "5". Do the types match?',
  ],
  "js-logic-concept": [
    "&& is the logical “AND”. Recall when “and” is true in everyday speech.",
    "“At least one” is about ||, not &&.",
    "The expression a && b is true only if the condition holds for both at once.",
  ],
  "js-logic-code": [
    "You need to check two conditions at once: the age and having a ticket.",
    "Age “at least 12” is the comparison age >= 12. The ticket is already a boolean value hasTicket.",
    "Join the two conditions with the logical AND (&&) and return the result with return.",
  ],
  "js-else-if-predict": [
    "Conditions are checked from top to bottom, and the first matching branch runs.",
    "score = 75. Does it pass the check score >= 90? And score >= 75?",
    "The first condition is false, the second is true (75 >= 75) — the letter from the second branch is printed, and no further checks run.",
  ],
  "js-else-if-code": [
    "You need three cases: the number is greater than zero, less than zero and equal to zero.",
    "Use if for the first case, else if for the second and a return at the end for the rest. The strings must be exactly as in the task.",
    'Check n > 0 → "положительное", then n < 0 → "отрицательное", and if neither — return "ноль".',
  ],
  "js-else-if-fix": [
    "Check the function on boundary values: what does it return for exactly 90 and exactly 75?",
    "The bug is in the comparison operators: the condition “90 and above” must include the number 90 itself.",
    "> does not include the boundary. Replace it in both conditions with the “greater than or equal to” operator.",
  ],
  // ---------- Module 3. Loops ----------
  "js-for-predict": [
    "Write down the values i takes: where it starts, when the loop stops, how much it grows.",
    "i starts at 1, grows by 1 (i++) and the loop runs while i <= 3.",
    "Write down all values of i for which the condition i <= 3 is still true — each one is printed on its own line.",
  ],
  "js-for-fill": [
    "The loop starts at 0 and must stop after 4. Which condition makes that happen?",
    "Five repetitions: 0, 1, 2, 3, 4. The number 5 must not be printed.",
    "You need the “strictly less than” comparison operator: when i = 5 the condition must become false.",
  ],
  "js-for-code": [
    "Create a variable for the sum before the loop and start it at 0.",
    "Go through the numbers from 1 to n inclusive with a for loop and add i to the sum at every step.",
    "After the loop, return the sum with return. For n = 0 the loop never runs — the sum stays 0, which is exactly what you need.",
  ],
  "js-while-concept": [
    "Think about what is easy to set in the for header and what isn't.",
    "for is good when you know the range: from and to. while checks only a condition.",
    "while is chosen when you need to repeat “until something happens”, and the number of repetitions is not known in advance.",
  ],
  "js-while-predict": [
    "Follow n: where it starts, what happens at every step and when the loop stops.",
    "The loop prints n and decreases it by 1 while n > 0. After the loop there is one more console.log.",
    "Count how many times the loop body runs before n becomes 0 — and don't forget the line printed after the loop.",
  ],
  "js-while-code": [
    "Think about how to “cut off” the last digit of a number and how many times you can do that.",
    "Dividing by 10 and rounding down (Math.floor(n / 10)) removes the last digit. Count how many times this happens.",
    "Start the counter at 1 (every number has at least one digit), and in a while (n >= 10) loop remove a digit and increase the counter.",
  ],
  "js-break-continue-predict": [
    "Look at what continue does: it skips the rest of the loop body for the current i.",
    "i % 2 === 0 checks for even numbers. For even i, continue fires and console.log does not run.",
    "Of the numbers from 1 to 5, only the odd ones are printed — each on its own line.",
  ],
  "js-break-continue-code": [
    "You need to go through all characters of the string and count the matching ones.",
    "A character of a string by its number is text[i], the length is text.length. Create a counter before the loop.",
    "In a loop from 0 to text.length compare text[i] with char; if they match, increase the counter. Return it at the end.",
  ],
  "js-break-continue-fix": [
    "Check the function on a small number, for example factorial(3): what values does i take?",
    "Look at which number the loop starts from. What happens if you multiply the result by that number?",
    "The loop starts at 0, and multiplying by 0 wipes out the whole product. Which number should the loop start from?",
  ],
  // ---------- Module 4. Functions and arrays ----------
  "js-functions-concept": [
    "Recall where the value “goes” after return.",
    "console.log prints a value, return does not. Think about what happens to the function itself after return.",
    "return immediately ends the function and hands the value to the place it was called from.",
  ],
  "js-functions-predict": [
    "Compare the two functions: what is the difference between them?",
    "double returns the result with return, while noReturn only calculates n * 2 but returns nothing.",
    "A function without return returns a special “nothing” value. What is it called in JavaScript?",
  ],
  "js-functions-code": [
    "The function must return a string with return, not print it.",
    "A string is easy to build with a template string in backticks: ${name} inside inserts the name.",
    "Keep the format exactly: the word «Привет», a comma, a space, the name and an exclamation mark at the end.",
  ],
  "js-arrays-choice": [
    "Recall how the lesson accessed the first element of an array.",
    "Element numbering in JavaScript does not start from one.",
    "The last element of a three-element array has index 2. What is the index of the first one then?",
  ],
  "js-arrays-fill": [
    "You need an array method that adds an element to the end.",
    "Methods that change an array are called with a dot: fruits.method(value).",
    "It is a short English verb meaning “to shove something onto the end” — it was shown in the lesson on arrays.",
  ],
  "js-arrays-code": [
    "Create a sum before the loop and go through all elements of the array.",
    "A for...of loop is handy: for (const n of numbers) { ... } — add n to the sum at every step.",
    "Start the sum at 0 — that way an empty array gives 0 right away — and return it after the loop.",
  ],
  "js-array-methods-predict": [
    "Go step by step: what does map do and what does join do?",
    "map applies a function to every element and creates a new array. join glues the elements into a string with the given separator.",
    "Every number is multiplied by 2, and then the elements are joined with a comma and a space — one output line.",
  ],
  "js-array-methods-code": [
    "You need to pick elements by a condition — arrays have a special method for that.",
    "filter returns a new array of the elements for which the function returned true. Evenness is checked with the remainder of division by 2.",
    "Return numbers.filter(...) with a function that checks that n % 2 equals 0.",
  ],
  "js-array-methods-fix": [
    "Check it on an array with two negative numbers, for example [3, -1, -5]: what does the function return?",
    "The loop keeps going after the first match and overwrites result with every following negative number.",
    "As soon as the first negative number is found, return it right away with return — and return null only if the loop finished without a match.",
  ],
};
