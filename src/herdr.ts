// Talking back to Herdr from inside the plugin.
//
// Everything goes through the Herdr CLI (`HERDR_BIN_PATH`, injected by
// Herdr into plugin commands) rather than the raw socket, so the plugin
// stays portable across Unix sockets and Windows named pipes. The CLI
// prints one JSON object per command: `{ id, result }` on success.

import { spawnSync } from "node:child_process";

import type {
  LayoutSnapshot,
  PaneInfo,
  Snapshot,
  SnapshotNeed,
  TabInfo,
  TaskContext,
  WorkspaceInfo,
} from "./tasks.js";

export function herdrBin(env: NodeJS.ProcessEnv = process.env): string {
  return env.HERDR_BIN_PATH || "herdr";
}

interface HerdrResponse<T> {
  id?: string;
  result?: T;
  error?: { code?: string; message?: string };
}

// Run one Herdr CLI command and return its parsed `result` object.
// Throws with Herdr's own error text when the command fails.
export function runHerdr<T>(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): T {
  const child = spawnSync(herdrBin(env), args, {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (child.error) {
    throw new Error(`could not run ${herdrBin(env)}: ${child.error.message}`);
  }
  const stdout = (child.stdout || "").trim();
  let parsed: HerdrResponse<T> | null = null;
  if (stdout) {
    try {
      parsed = JSON.parse(stdout.split("\n").at(-1) ?? "") as HerdrResponse<T>;
    } catch {
      parsed = null;
    }
  }
  if (child.status !== 0) {
    let stderrDetail = (child.stderr || "").trim();
    try {
      const stderrParsed = JSON.parse(stderrDetail) as HerdrResponse<unknown>;
      stderrDetail = stderrParsed.error?.message || stderrDetail;
    } catch {
      // Plain-text stderr is already the detail.
    }
    const detail = parsed?.error?.message || stderrDetail || stdout;
    throw new Error(
      `herdr ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || !("result" in parsed)) {
    throw new Error(`herdr ${args.join(" ")} returned no JSON result`);
  }
  return parsed.result as T;
}

// Run a Herdr CLI command that prints no JSON result on success
// (`pane run` is silent). Throws with Herdr's error text on failure.
export function runHerdrVoid(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): void {
  const child = spawnSync(herdrBin(env), args, {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (child.error) {
    throw new Error(`could not run ${herdrBin(env)}: ${child.error.message}`);
  }
  if (child.status !== 0) {
    let detail = (child.stderr || "").trim() || (child.stdout || "").trim();
    try {
      const parsed = JSON.parse(detail) as HerdrResponse<unknown>;
      detail = parsed.error?.message || detail;
    } catch {
      // Plain-text output is already the detail.
    }
    throw new Error(`herdr ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`);
  }
}

// Build the snapshot parts a task asked for. `context.trainerPaneId` is
// the pane the trainer itself runs in; the layout is that pane's tab.
export function fetchSnapshot(
  needs: SnapshotNeed[],
  context: TaskContext,
  env: NodeJS.ProcessEnv = process.env,
): Snapshot {
  const snapshot: Snapshot = {};
  for (const need of needs) {
    if (need === "layout") {
      const result = runHerdr<{ layout: RawLayout }>(
        ["pane", "layout", "--pane", context.trainerPaneId],
        env,
      );
      snapshot.layout = normalizeLayout(result.layout);
    } else if (need === "layouts") {
      // One layout call per tab, through any pane in that tab.
      const panesResult = runHerdr<{ panes?: PaneInfo[] }>(
        ["pane", "list"],
        env,
      );
      const layouts: Record<string, LayoutSnapshot> = {};
      const seenTabs = new Set<string>();
      for (const pane of panesResult.panes ?? []) {
        if (seenTabs.has(pane.tab_id)) continue;
        seenTabs.add(pane.tab_id);
        const result = runHerdr<{ layout: RawLayout }>(
          ["pane", "layout", "--pane", pane.pane_id],
          env,
        );
        layouts[pane.tab_id] = normalizeLayout(result.layout);
      }
      snapshot.layouts = layouts;
    } else if (need === "overlay") {
      try {
        const result = runHerdr<{ overlay?: string | null }>(
          ["client", "overlay"],
          env,
        );
        snapshot.overlay = result.overlay ?? null;
      } catch {
        // Stock Herdr has no client overlay reporting; leave the
        // snapshot field undefined so the task can fall back.
        delete snapshot.overlay;
      }
    } else if (need === "panes") {
      const result = runHerdr<{ panes?: PaneInfo[] }>(["pane", "list"], env);
      snapshot.panes = result.panes ?? [];
    } else if (need === "tabs") {
      const result = runHerdr<{ tabs?: TabInfo[] }>(["tab", "list"], env);
      snapshot.tabs = result.tabs ?? [];
    } else if (need === "workspaces") {
      const result = runHerdr<{ workspaces?: WorkspaceInfo[] }>(
        ["workspace", "list"],
        env,
      );
      snapshot.workspaces = result.workspaces ?? [];
    } else {
      throw new Error(`unknown snapshot part: ${need satisfies never}`);
    }
  }
  return snapshot;
}

interface RawLayout {
  tab_id: string;
  workspace_id: string;
  focused_pane_id: string;
  zoomed?: boolean;
  panes: Array<{
    pane_id: string;
    focused?: boolean;
    rect: { x: number; y: number; width: number; height: number };
  }>;
}

export function normalizeLayout(layout: RawLayout): LayoutSnapshot {
  if (!layout || !Array.isArray(layout.panes)) {
    throw new Error("herdr pane layout returned no panes");
  }
  return {
    tab_id: layout.tab_id,
    workspace_id: layout.workspace_id,
    focused_pane_id: layout.focused_pane_id,
    zoomed: Boolean(layout.zoomed),
    panes: layout.panes.map((pane) => ({
      pane_id: pane.pane_id,
      focused: Boolean(pane.focused),
      rect: {
        x: pane.rect.x,
        y: pane.rect.y,
        width: pane.rect.width,
        height: pane.rect.height,
      },
    })),
  };
}
