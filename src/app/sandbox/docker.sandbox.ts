import { execFile, spawn } from "child_process";
import crypto from "crypto";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const SANDBOX_IMAGE = process.env.SANDBOX_IMAGE || "node:22-alpine";
const IDLE_TIMEOUT_MS = Number(process.env.SANDBOX_IDLE_TIMEOUT_MS ?? 10 * 60 * 1000);
const DEFAULT_CMD_TIMEOUT_MS = 10_000;
const MAX_OUTPUT_CHARS = 12_000;
const WORKSPACE_ROOT = "/workspace";

interface SandboxEntry {
    containerName: string;
    timer: NodeJS.Timeout;
}

export interface ExecResult {
    stdout: string;
    stderr: string;
    exitCode: number;
}

function resolveWorkspacePath(filePath: string): string {
    const normalized = path.posix.normalize(
        filePath.startsWith("/") ? filePath : path.posix.join(WORKSPACE_ROOT, filePath)
    );
    if (normalized !== WORKSPACE_ROOT && !normalized.startsWith(`${WORKSPACE_ROOT}/`)) {
        throw new Error(`Access denied: path must stay inside ${WORKSPACE_ROOT}`);
    }
    return normalized;
}

function truncate(text: string): string {
    if (text.length <= MAX_OUTPUT_CHARS) return text;
    return `${text.slice(0, MAX_OUTPUT_CHARS)}\n... [truncated ${text.length - MAX_OUTPUT_CHARS} chars]`;
}

function makeContainerName(sessionId: string): string {
    const safe = sessionId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20) || "session";
    const hash = crypto.createHash("sha256").update(sessionId).digest("hex").slice(0, 8);
    return `agent-sandbox-${safe}-${hash}`;
}

class DockerSandboxManager {
    private containers = new Map<string, SandboxEntry>();

    constructor() {
        const cleanup = () => {
            void this.destroyAll();
        };
        process.once("SIGINT", cleanup);
        process.once("SIGTERM", cleanup);
    }

    private resetIdleTimer(sessionId: string, entry: SandboxEntry): void {
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => {
            void this.destroy(sessionId);
        }, IDLE_TIMEOUT_MS);
        entry.timer.unref();
    }

    async ensureContainer(sessionId: string): Promise<string> {
        const existing = this.containers.get(sessionId);
        if (existing) {
            this.resetIdleTimer(sessionId, existing);
            return existing.containerName;
        }

        const containerName = makeContainerName(sessionId);

        // Remove any leftover container with the same name (e.g., after a crash)
        await execFileAsync("docker", ["rm", "-f", containerName]).catch(() => undefined);

        await execFileAsync("docker", [
            "run",
            "-d",
            "--rm",
            "--name", containerName,
            "--network=none",
            "--memory=256m",
            "--cpus=0.5",
            "--pids-limit=64",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--user=1000:1000",
            "--read-only",
            "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
            "--tmpfs", `${WORKSPACE_ROOT}:rw,nosuid,size=64m,uid=1000,gid=1000`,
            "-w", WORKSPACE_ROOT,
            SANDBOX_IMAGE,
            "sleep", "infinity",
        ]);

        const entry: SandboxEntry = {
            containerName,
            timer: setTimeout(() => {
                void this.destroy(sessionId);
            }, IDLE_TIMEOUT_MS),
        };
        entry.timer.unref();
        this.containers.set(sessionId, entry);

        return containerName;
    }

    async exec(sessionId: string, command: string, timeoutMs = DEFAULT_CMD_TIMEOUT_MS): Promise<ExecResult> {
        const containerName = await this.ensureContainer(sessionId);
        try {
            const { stdout, stderr } = await execFileAsync(
                "docker",
                ["exec", containerName, "/bin/sh", "-c", command],
                { timeout: timeoutMs, maxBuffer: 1024 * 1024 }
            );
            return {
                stdout: truncate(stdout),
                stderr: truncate(stderr),
                exitCode: 0,
            };
        } catch (err: any) {
            return {
                stdout: truncate(String(err.stdout ?? "")),
                stderr: truncate(String(err.stderr ?? err.message ?? "Command failed")),
                exitCode: typeof err.code === "number" ? err.code : 1,
            };
        }
    }

    async writeFile(sessionId: string, filePath: string, content: string): Promise<string> {
        const containerName = await this.ensureContainer(sessionId);
        const targetPath = resolveWorkspacePath(filePath);
        const parentDir = path.posix.dirname(targetPath);

        await execFileAsync("docker", ["exec", containerName, "mkdir", "-p", parentDir]);

        await new Promise<void>((resolve, reject) => {
            const child = spawn("docker", ["exec", "-i", containerName, "tee", targetPath], {
                stdio: ["pipe", "ignore", "pipe"],
            });
            let stderr = "";
            child.stderr.on("data", (chunk) => {
                stderr += chunk.toString();
            });
            child.on("error", reject);
            child.on("close", (code) => {
                if (code === 0) resolve();
                else reject(new Error(stderr || `Failed to write ${targetPath} (exit ${code})`));
            });
            child.stdin.end(content, "utf-8");
        });

        return `Wrote ${content.length} bytes to ${targetPath}`;
    }

    async readFile(sessionId: string, filePath: string): Promise<string> {
        const containerName = await this.ensureContainer(sessionId);
        const targetPath = resolveWorkspacePath(filePath);
        const { stdout } = await execFileAsync(
            "docker",
            ["exec", containerName, "cat", targetPath],
            { timeout: DEFAULT_CMD_TIMEOUT_MS, maxBuffer: 1024 * 1024 }
        );
        return truncate(stdout);
    }

    async destroy(sessionId: string): Promise<void> {
        const entry = this.containers.get(sessionId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.containers.delete(sessionId);
        await execFileAsync("docker", ["rm", "-f", entry.containerName]).catch(() => undefined);
    }

    async destroyAll(): Promise<void> {
        const sessions = Array.from(this.containers.keys());
        await Promise.all(sessions.map((id) => this.destroy(id)));
    }
}

export const dockerSandbox = new DockerSandboxManager();
