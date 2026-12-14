import { tool } from "langchain";
import { z } from "zod";

export const calculate = (num1: number, num2: number, mod: "+" | "-" | "*" | "/") => {
    console.log("AI is Calling")
    switch (mod) {
        case "+":
            return String(num1 + num2);
        case "-":
            return String(num1 - num2);
        case "*":
            return String(num1 * num2);
        case "/":
            if (num2 === 0) return "Error: Division by zero";
            return String(num1 / num2);
    }
};

export const calculatorTool = tool(
    ({ num1, num2, mod }) => calculate(num1, num2, mod),
    {
        name: "calculator",
        description: "Perform basic arithmetic (+, -, *, /) on two numbers.",
        schema: z.object({
            num1: z.number().describe("The first number"),
            num2: z.number().describe("The second number"),
            mod: z.enum(["+", "-", "*", "/"]).describe("The arithmetic operator"),
        }),
    }
);
