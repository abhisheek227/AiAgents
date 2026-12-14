import { ChatOpenRouter } from "@langchain/openrouter";
import { createAgent } from "langchain";
import { calculatorTool } from "./tools/calculator.js";

export const openRouter = new ChatOpenRouter({
    apiKey: process.env.API_KEY,
    baseURL: process.env.AI_URL,
    model: process.env.AI_MODEL,
    temperature: 0.7,
});

export const chatAgent = createAgent({
    model: openRouter,
    tools: [calculatorTool],
});

