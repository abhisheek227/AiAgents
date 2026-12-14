import { MemorySaver } from "@langchain/langgraph";
import { ChatOpenRouter } from "@langchain/openrouter";
import { createAgent, humanInTheLoopMiddleware, piiMiddleware, type ReactAgent } from "langchain";
import { calculatorTool } from "./tools/calculator.js";
import { sandboxTools } from "./tools/sandbox.js";

export const openRouter = new ChatOpenRouter({
    apiKey: process.env.API_KEY,
    baseURL: process.env.AI_URL,
    model: process.env.AI_MODEL,
    temperature: 0.7,
});

const checkpointer = new MemorySaver();

export const chatAgent: ReactAgent = createAgent({
    model: openRouter,
    tools: [calculatorTool, ...sandboxTools],
    checkpointer,
    middleware: [
        piiMiddleware("email", {
            strategy: "redact",
            applyToInput: true,
        }),
        piiMiddleware("credit_card", {
            strategy: "mask",
            applyToInput: true,
        }),
        piiMiddleware("api_key", {
            detector: /sk-[a-zA-Z0-9]{32}/,
            strategy: "block",
            applyToInput: true,
        }),
        humanInTheLoopMiddleware({
            interruptOn: {
                calculator: {
                    allowedDecisions: ["approve", "edit", "reject", "respond"],
                },
                sandbox_exec: {
                    allowedDecisions: ["approve", "edit", "reject", "respond"],
                },
                sandbox_write_file: false,
                sandbox_read_file: false,
            },
        }),
    ],
});

