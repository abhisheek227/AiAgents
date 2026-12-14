import { tool } from "langchain";
import { z } from "zod";
import { dockerSandbox } from "../sandbox/docker.sandbox.js";

function getSessionId(config?: { configurable?: Record<string, unknown> }): string {
    const threadId = config?.configurable?.thread_id;
    return typeof threadId === "string" && threadId.length > 0 ? threadId : "default";
}

export const sandboxExecTool = tool(
    async ({ command, timeoutMs }, config) => {
        const sessionId = getSessionId(config);
        const result = await dockerSandbox.exec(sessionId, command, timeoutMs);
        return JSON.stringify(result);
    },
    {
        name: "sandbox_exec",
        description:
            "Run a shell command inside an isolated Docker sandbox (/workspace, no internet, Node.js installed).",
        schema: z.object({
            command: z.string().describe("Shell command to execute inside /workspace"),
            timeoutMs: z
                .number()
                .int()
                .min(1000)
                .max(30000)
                .optional()
                .describe("Optional timeout in milliseconds (default 10000, max 30000)"),
        }),
    }
);

export const sandboxWriteFileTool = tool(
    async ({ filePath, content }, config) => {
        const sessionId = getSessionId(config);
        return await dockerSandbox.writeFile(sessionId, filePath, content);
    },
    {
        name: "sandbox_write_file",
        description: "Write or overwrite a file inside the sandbox /workspace directory.",
        schema: z.object({
            filePath: z.string().describe("Relative path inside /workspace (e.g. 'index.js')"),
            content: z.string().describe("File contents to write"),
        }),
    }
);

export const sandboxReadFileTool = tool(
    async ({ filePath }, config) => {
        const sessionId = getSessionId(config);
        return await dockerSandbox.readFile(sessionId, filePath);
    },
    {
        name: "sandbox_read_file",
        description: "Read a file from the sandbox /workspace directory.",
        schema: z.object({
            filePath: z.string().describe("Relative path inside /workspace (e.g. 'index.js')"),
        }),
    }
);

export const sandboxTools = [sandboxExecTool, sandboxWriteFileTool, sandboxReadFileTool];
