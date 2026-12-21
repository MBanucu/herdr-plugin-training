// Durable training progress, kept in the plugin state directory that
// Herdr provides (`HERDR_PLUGIN_STATE_DIR`). Shape:
//
//   { "completed": { "<task-id>": { "at": "<iso time>", "attempts": 1 } } }

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Completion {
  at: string;
  attempts: number;
  completions: number;
}

export interface Progress {
  completed: Record<string, Completion>;
}

export function stateDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.HERDR_PLUGIN_STATE_DIR) return env.HERDR_PLUGIN_STATE_DIR;
  const stateHome =
    env.XDG_STATE_HOME || join(env.HOME || homedir(), ".local", "state");
  return join(stateHome, "herdr", "plugins", "mbanucu.training");
}

export function progressPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(stateDir(env), "progress.json");
}

export function loadProgress(env: NodeJS.ProcessEnv = process.env): Progress {
  try {
    const parsed = JSON.parse(
      readFileSync(progressPath(env), "utf8"),
    ) as Progress;
    if (parsed && typeof parsed === "object" && parsed.completed) {
      return parsed;
    }
  } catch {
    // Missing or unreadable progress simply means "nothing done yet".
  }
  return { completed: {} };
}

export function saveProgress(
  progress: Progress,
  env: NodeJS.ProcessEnv = process.env,
): void {
  mkdirSync(stateDir(env), { recursive: true });
  writeFileSync(progressPath(env), `${JSON.stringify(progress, null, 2)}\n`);
}

export function recordCompletion(
  taskId: string,
  attempts: number,
  env: NodeJS.ProcessEnv = process.env,
): Progress {
  const progress = loadProgress(env);
  const previous = progress.completed[taskId];
  progress.completed[taskId] = {
    at: new Date().toISOString(),
    attempts: (previous?.attempts ?? 0) + attempts,
    completions: (previous?.completions ?? 0) + 1,
  };
  saveProgress(progress, env);
  return progress;
}

export function resetProgress(env: NodeJS.ProcessEnv = process.env): void {
  rmSync(progressPath(env), { force: true });
}
