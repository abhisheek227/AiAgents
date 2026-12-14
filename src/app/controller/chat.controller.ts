import { Request, Response } from "express";
import fs from "fs/promises";
import path from "path";
import { AIMessage, BaseMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { type Decision, type HITLRequest, type HITLResponse, type Interrupt } from "langchain";
import { chatAgent } from "../chat.agent.js";

const HISTORY_FILE = path.join(process.cwd(), "chat-history.json");
const initializedThreads = new Set<string>();

interface StoredMessage {
    role: "system" | "user" | "assistant";
    content: string;
}

type HistoryStore = Record<string, StoredMessage[]>;

async function readStore(): Promise<HistoryStore> {
    try {
        const data = await fs.readFile(HISTORY_FILE, "utf-8");
        return JSON.parse(data);
    } catch (error: any) {
        if (error.code === "ENOENT") return {};
        throw error;
    }
}

async function writeStore(store: HistoryStore): Promise<void> {
    await fs.writeFile(HISTORY_FILE, JSON.stringify(store, null, 2), "utf-8");
}

function toLangChainMessages(messages: StoredMessage[]): BaseMessage[] {
    return messages.map((m) => {
        if (m.role === "system") return new SystemMessage(m.content);
        if (m.role === "assistant") return new AIMessage(m.content);
        return new HumanMessage(m.content);
    });
}

export const chatController = async (req: Request, res: Response) => {
    try {
        const { msg, sessionId, decisions } = (req.body || {}) as {
            msg?: string;
            sessionId?: string;
            decisions?: Decision[];
        };

        if (!sessionId || (!msg && !decisions)) {
            return res.status(400).json({
                error: "sessionId and either msg or decisions are required",
            });
        }

        const config = { configurable: { thread_id: sessionId } };
        const store = await readStore();
        if (!store[sessionId]) {
            store[sessionId] = [
                { role: "system", content: "You are a helpful AI assistant." }
            ];
        }

        let result;
        if (decisions) {
            const resume: HITLResponse = { decisions };
            result = await chatAgent.invoke(new Command({ resume }), config);
        } else {
            store[sessionId].push({ role: "user", content: msg! });
            await writeStore(store);

            const messages = initializedThreads.has(sessionId)
                ? [new HumanMessage(msg!)]
                : toLangChainMessages(store[sessionId]);

            initializedThreads.add(sessionId);
            result = await chatAgent.invoke({ messages }, config);
        }

        const interrupts = (result as { __interrupt__?: Interrupt<HITLRequest>[] }).__interrupt__;
        if (interrupts && interrupts.length > 0) {
            return res.status(200).json({
                interrupted: true,
                interrupts: interrupts.map((item) => item.value),
            });
        }

        const lastMessage = result.messages[result.messages.length - 1];
        const replyText =
            typeof lastMessage.content === "string"
                ? lastMessage.content
                : JSON.stringify(lastMessage.content);
        store[sessionId].push({ role: "assistant", content: replyText });
        await writeStore(store);

        return res.status(200).json({
            interrupted: false,
            reply: replyText,
        });
    } catch (error: any) {
        console.error("Chat error:", error);
        return res.status(500).json({ error: "Failed to process chat" });
    }
};
