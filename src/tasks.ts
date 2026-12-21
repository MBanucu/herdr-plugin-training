// Task definitions and their checkers.
//
// A task is graded on the resulting Herdr state, never on the keystrokes
// that produced it. Splitting a pane with the keyboard, the mouse, or the
// CLI all count the same, because the skill being taught is the feature,
// not one particular input path.
//
// Each task declares which parts of a snapshot it needs (`needs`), how to
// capture the baseline when the task starts (`baseline`), and how to grade
// a later snapshot against that baseline (`check`).

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutPane {
  pane_id: string;
  focused: boolean;
  rect: Rect;
}

export interface LayoutSnapshot {
  tab_id: string;
  workspace_id: string;
  focused_pane_id: string;
  zoomed: boolean;
  panes: LayoutPane[];
}

export interface PaneInfo {
  pane_id: string;
  tab_id: string;
  workspace_id: string;
  focused: boolean;
  [key: string]: unknown;
}

export interface TabInfo {
  tab_id: string;
  workspace_id: string;
  focused: boolean;
  label?: string;
  [key: string]: unknown;
}

export interface WorkspaceInfo {
  workspace_id: string;
  focused: boolean;
  active_tab_id?: string;
  label?: string;
  [key: string]: unknown;
}

// Only the parts a task asked for in `needs` are present.
export interface Snapshot {
  layout?: LayoutSnapshot;
  panes?: PaneInfo[];
  tabs?: TabInfo[];
  workspaces?: WorkspaceInfo[];
}

export type SnapshotNeed = "layout" | "panes" | "tabs" | "workspaces";

export interface TaskContext {
  trainerPaneId: string;
}

export type VerdictStatus = "waiting" | "wrong" | "done";

export interface Verdict {
  status: VerdictStatus;
  message: string;
}

export interface Task<Baseline> {
  id: string;
  title: string;
  needs: SnapshotNeed[];
  instructions: string[];
  hint: string[];
  success: string;
  baseline(snapshot: Snapshot, context: TaskContext): Baseline;
  check(baseline: Baseline, snapshot: Snapshot): Verdict;
}

// A task with its baseline type erased, as the trainer handles them.
export type AnyTask = Task<unknown>;

function overlap(
  aStart: number,
  aLength: number,
  bStart: number,
  bLength: number,
): number {
  return Math.min(aStart + aLength, bStart + bLength) - Math.max(aStart, bStart);
}

export type Direction = "right" | "left" | "below" | "above";

// Where is `rect` relative to `anchor`? Returns null when the two are not
// adjacent in any direction.
export function relativeDirection(anchor: Rect, rect: Rect): Direction | null {
  const verticalOverlap = overlap(anchor.y, anchor.height, rect.y, rect.height);
  const horizontalOverlap = overlap(anchor.x, anchor.width, rect.x, rect.width);
  // Layout rects tile the tab exactly, so an adjacent pane starts exactly
  // where the anchor ends. Allow one cell of slack for borders/rounding.
  if (Math.abs(rect.x - (anchor.x + anchor.width)) <= 1 && verticalOverlap > 0) {
    return "right";
  }
  if (Math.abs(rect.x + rect.width - anchor.x) <= 1 && verticalOverlap > 0) {
    return "left";
  }
  if (Math.abs(rect.y - (anchor.y + anchor.height)) <= 1 && horizontalOverlap > 0) {
    return "below";
  }
  if (Math.abs(rect.y + rect.height - anchor.y) <= 1 && horizontalOverlap > 0) {
    return "above";
  }
  return null;
}

interface SplitRightBaseline {
  trainerPaneId: string;
  paneIds: string[];
  // Two-step task: first split right, then close the new pane. The
  // checker records the new pane's id once it has seen it on the
  // trainer's right, so its later disappearance can be graded as the
  // closing step rather than as "nothing happened yet".
  rightPaneId: string | null;
}

const splitRight: Task<SplitRightBaseline> = {
  id: "split-right",
  title: "Split a pane to the right and close it",
  needs: ["layout"],
  instructions: [
    "Step 1: split this training pane so that a new pane opens directly to its right. Step 2: close that new pane again.",
    "",
    "With the default keybindings: press the prefix key (Ctrl+B), let go, then press V to split. The prefix tells Herdr that the next key is a command for Herdr itself instead of input for the program in the pane. Splitting moves focus into the new pane; press prefix, then X to close the focused pane.",
  ],
  hint: [
    "Ctrl+B, then V splits to the right; prefix, then X closes the focused pane. If you remapped the prefix or these bindings, use your own keys instead; what counts is the new pane on the right and then its closing, not which keys produced them. Press prefix+? to see your active bindings.",
  ],
  success:
    "That is the pane round trip: prefix+V split this pane so two " +
    "panes sat side by side in one tab, each running its own program, " +
    "and prefix+X closed the focused one again. Remember that " +
    "prefix+X closes whichever pane is focused, without asking, so " +
    "check the focus first when a pane has work in it you want to " +
    "keep; prefix+H/J/K/L moves focus between panes.",

  baseline(snapshot, context) {
    return {
      trainerPaneId: context.trainerPaneId,
      paneIds: (snapshot.layout?.panes ?? []).map((pane) => pane.pane_id),
      rightPaneId: null,
    };
  },

  check(baseline, snapshot) {
    const panes = snapshot.layout?.panes ?? [];
    const trainer = panes.find((pane) => pane.pane_id === baseline.trainerPaneId);
    if (!trainer) {
      return {
        status: "waiting",
        message:
          "The training pane is not in this tab's layout right now. " +
          "Switch back to the tab that holds it to continue.",
      };
    }

    const known = new Set(baseline.paneIds);
    const newPanes = panes.filter((pane) => !known.has(pane.pane_id));

    // Step 2: the pane that opened on the right must be closed again.
    if (baseline.rightPaneId !== null) {
      if (!panes.some((pane) => pane.pane_id === baseline.rightPaneId)) {
        return { status: "done", message: "Split to the right, then closed." };
      }
      return {
        status: "waiting",
        message:
          "Step 1 done: the new pane is on the right. Now close it: " +
          "focus it (prefix+L from here, if focus is not already " +
          "there) and press prefix, then X.",
      };
    }

    if (newPanes.length === 0) {
      return { status: "waiting", message: "Watching for a new pane..." };
    }

    const directions = newPanes.map((pane) =>
      relativeDirection(trainer.rect, pane.rect),
    );

    const rightIndex = directions.indexOf("right");
    if (rightIndex !== -1) {
      baseline.rightPaneId = (newPanes[rightIndex] as LayoutPane).pane_id;
      return {
        status: "waiting",
        message:
          "Step 1 done: the new pane is on the right. Now close it: " +
          "focus it (prefix+L from here, if focus is not already " +
          "there) and press prefix, then X.",
      };
    }
    if (directions.includes("below")) {
      return {
        status: "wrong",
        message:
          "A new pane opened below the training pane. That is a split " +
          "down (prefix, then Minus by default). Close that pane (focus " +
          "it, then prefix, then X) or keep it, focus the training " +
          "pane, and split it to the right instead.",
      };
    }
    if (directions.includes("left") || directions.includes("above")) {
      return {
        status: "wrong",
        message:
          "A new pane opened next to the training pane, but not on its " +
          "right side. Focus the training pane itself and split it to " +
          "the right.",
      };
    }
    return {
      status: "wrong",
      message:
        "A new pane appeared in this tab, but not directly beside the " +
        "training pane. Focus the training pane itself, then split it " +
        "to the right.",
    };
  },
};

interface NewTabBaseline {
  trainerTabId: string;
  trainerWorkspaceId: string;
  tabIds: string[];
  workspaceIds: string[];
}

// The tab the user is actually looking at: the active tab of the focused
// workspace. A tab's own `focused` flag only says it is active inside its
// workspace, which stays true while the user is in another workspace.
function currentTabId(snapshot: Snapshot): string | null {
  const workspace = (snapshot.workspaces ?? []).find((entry) => entry.focused);
  if (workspace?.active_tab_id) return workspace.active_tab_id;
  const tab = (snapshot.tabs ?? []).find(
    (entry) => entry.focused && entry.workspace_id === workspace?.workspace_id,
  );
  return tab?.tab_id ?? null;
}

const newTabAndBack: Task<NewTabBaseline> = {
  id: "new-tab-and-back",
  title: "Create a new tab and switch back",
  needs: ["layout", "tabs", "workspaces"],
  instructions: [
    "Create a new tab in this workspace, then switch back to this tab.",
    "",
    "With the default keybindings: press the prefix key (Ctrl+B), let go, then press C to create the tab. Herdr switches you into the new tab; press prefix, then P to go back to the previous tab. A tab is a separate pane layout inside the same workspace, so everything here keeps running while you are away.",
  ],
  hint: [
    "Prefix, then C creates a tab; prefix, then P goes to the previous tab and prefix, then N to the next. Clicking the tab labels in the tab bar also works. If you remapped these bindings, use your own keys; what counts is the new tab and your return to this one.",
  ],
  success:
    "That is the tab round trip: this workspace now holds more than one " +
    "tab, each with its own pane layout, and prefix+P / prefix+N (or " +
    "clicking the tab bar) moves between them without disturbing what " +
    "runs in either.",

  baseline(snapshot) {
    return {
      trainerTabId: snapshot.layout?.tab_id ?? "",
      trainerWorkspaceId: snapshot.layout?.workspace_id ?? "",
      tabIds: (snapshot.tabs ?? []).map((tab) => tab.tab_id),
      workspaceIds: (snapshot.workspaces ?? []).map(
        (workspace) => workspace.workspace_id,
      ),
    };
  },

  check(baseline, snapshot) {
    const tabs = snapshot.tabs ?? [];
    const knownTabs = new Set(baseline.tabIds);
    const newTabs = tabs.filter((tab) => !knownTabs.has(tab.tab_id));
    const newTabsHere = newTabs.filter(
      (tab) => tab.workspace_id === baseline.trainerWorkspaceId,
    );
    const current = currentTabId(snapshot);

    if (newTabsHere.length > 0) {
      if (current === baseline.trainerTabId) {
        return {
          status: "done",
          message: "New tab created and you switched back to this tab.",
        };
      }
      return {
        status: "waiting",
        message:
          "New tab created. Now switch back to the training tab: " +
          "prefix, then P, or click its label in the tab bar.",
      };
    }

    const knownWorkspaces = new Set(baseline.workspaceIds);
    const newWorkspaces = (snapshot.workspaces ?? []).filter(
      (workspace) => !knownWorkspaces.has(workspace.workspace_id),
    );
    if (newWorkspaces.length > 0) {
      return {
        status: "wrong",
        message:
          "That created a new workspace, not a new tab. A workspace is " +
          "a whole separate set of tabs (prefix, then Shift+N by " +
          "default); a tab lives inside this workspace. Switch back " +
          "here and create a tab with prefix, then C.",
      };
    }
    if (newTabs.length > 0) {
      return {
        status: "wrong",
        message:
          "A new tab appeared, but in a different workspace. Switch " +
          "back to the workspace that holds the training pane and " +
          "create the tab there.",
      };
    }
    return { status: "waiting", message: "Watching for a new tab..." };
  },
};

export const tasks: AnyTask[] = [splitRight, newTabAndBack];

export function taskById(id: string): AnyTask | null {
  return tasks.find((task) => task.id === id) ?? null;
}
