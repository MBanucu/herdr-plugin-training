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
  // Layout of every tab, keyed by tab id (only with the "layouts" need).
  layouts?: Record<string, LayoutSnapshot>;
  // Kind of client overlay currently open ("help", "settings", ...),
  // or null when none is. Undefined when this Herdr does not report
  // client overlays (stock Herdr; Michael's fork does).
  overlay?: string | null;
  panes?: PaneInfo[];
  tabs?: TabInfo[];
  workspaces?: WorkspaceInfo[];
}

export type SnapshotNeed =
  | "layout"
  | "layouts"
  | "overlay"
  | "panes"
  | "tabs"
  | "workspaces";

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
  // How many actions the task takes. The time target is one second
  // per step, so a four-step task allows four seconds.
  steps: number;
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

interface SplitBaseline {
  trainerPaneId: string;
  paneIds: string[];
  // Two-step task: first split in the wanted direction, then close the
  // new pane. The checker records the new pane's id once it has seen it
  // in the wanted place, so its later disappearance can be graded as
  // the closing step rather than as "nothing happened yet".
  splitPaneId: string | null;
}

interface SplitTaskOptions {
  id: string;
  title: string;
  direction: "right" | "below";
  // Herdr names splits by the dividing line: split_vertical puts panes
  // side by side, split_horizontal stacks them.
  splitName: "vertical" | "horizontal";
  splitAdverb: "vertically" | "horizontally";
  configName: "split_vertical" | "split_horizontal";
  // Where the new pane opens, in words: "directly to its right".
  place: string;
  // The default split keys, in words: "press V".
  splitKeys: string;
  hintKeys: string;
  // Focus key that moves from the trainer into the new pane.
  focusKey: string;
  success: string;
  // The common wrong split and how to explain it.
  wrongDirection: Direction;
  wrongMessage: string;
  besideMessage: string;
}

// Tasks 1 and 2 are the same two-step shape in the two split
// directions: split the training pane, then close the new pane again.
function splitTask(options: SplitTaskOptions): Task<SplitBaseline> {
  const step1Done =
    `Step 1 done: the new pane is ${options.place}. Now close it: ` +
    `focus it (prefix+${options.focusKey} from here, if focus is not ` +
    "already there) and press prefix, then X.";
  return {
    id: options.id,
    title: options.title,
    steps: 2,
    needs: ["layout"],
    instructions: [
      `Step 1: split this training pane ${options.splitAdverb}, so that a new pane opens ${options.place}. Step 2: close that new pane again.`,
      "",
      `With the default keybindings: press the prefix key (Ctrl+B), let go, then ${options.splitKeys} to split. The prefix tells Herdr that the next key is a command for Herdr itself instead of input for the program in the pane. Herdr calls this the ${options.splitName} split (${options.configName} in the config), after the ${options.splitName} dividing line between the panes. Splitting moves focus into the new pane; press prefix, then X to close the focused pane.`,
    ],
    hint: [
      `${options.hintKeys}; prefix, then X closes the focused pane. If you remapped the prefix or these bindings, use your own keys instead; what counts is the new pane ${options.place} and then its closing, not which keys produced them. Press prefix+? to see your active bindings.`,
    ],
    success: options.success,

    baseline(snapshot, context) {
      return {
        trainerPaneId: context.trainerPaneId,
        paneIds: (snapshot.layout?.panes ?? []).map((pane) => pane.pane_id),
        splitPaneId: null,
      };
    },

    check(baseline, snapshot) {
      const panes = snapshot.layout?.panes ?? [];
      const trainer = panes.find(
        (pane) => pane.pane_id === baseline.trainerPaneId,
      );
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

      // Step 2: the pane that opened in the wanted place must close.
      if (baseline.splitPaneId !== null) {
        if (!panes.some((pane) => pane.pane_id === baseline.splitPaneId)) {
          return { status: "done", message: "Split, then closed." };
        }
        return { status: "waiting", message: step1Done };
      }

      if (newPanes.length === 0) {
        return { status: "waiting", message: "Watching for a new pane..." };
      }

      const directions = newPanes.map((pane) =>
        relativeDirection(trainer.rect, pane.rect),
      );

      const wantedIndex = directions.indexOf(options.direction);
      if (wantedIndex !== -1) {
        baseline.splitPaneId = (newPanes[wantedIndex] as LayoutPane).pane_id;
        return { status: "waiting", message: step1Done };
      }
      if (directions.includes(options.wrongDirection)) {
        return { status: "wrong", message: options.wrongMessage };
      }
      if (directions.some((direction) => direction !== null)) {
        return { status: "wrong", message: options.besideMessage };
      }
      return {
        status: "wrong",
        message:
          "A new pane appeared in this tab, but not directly beside " +
          "the training pane. Focus the training pane itself, then " +
          `split it so the new pane opens ${options.place}.`,
      };
    },
  };
}

const splitRight = splitTask({
  id: "split-right",
  title: "Split vertically and close the new pane",
  splitName: "vertical",
  splitAdverb: "vertically",
  configName: "split_vertical",
  direction: "right",
  place: "directly to its right",
  splitKeys: "press V",
  hintKeys: "Ctrl+B, then V splits vertically, new pane on the right",
  focusKey: "L",
  success:
    "That is the vertical split: prefix+V split this pane so two " +
    "panes sat side by side in one tab, each running its own program, " +
    "and prefix+X closed the focused one again. Remember that " +
    "prefix+X closes whichever pane is focused, without asking, so " +
    "check the focus first when a pane has work in it you want to " +
    "keep; prefix+H/J/K/L moves focus between panes.",
  wrongDirection: "below",
  wrongMessage:
    "A new pane opened below the training pane. That is the " +
    "horizontal split (prefix, then Minus by default), which is " +
    "the next task. " +
    "Close that pane (focus it, then prefix, then X) or keep it, " +
    "focus the training pane, and split it to the right instead.",
  besideMessage:
    "A new pane opened next to the training pane, but not on its " +
    "right side. Focus the training pane itself and split it to " +
    "the right.",
});

const splitDown = splitTask({
  id: "split-down",
  title: "Split horizontally and close the new pane",
  splitName: "horizontal",
  splitAdverb: "horizontally",
  configName: "split_horizontal",
  direction: "below",
  place: "directly below it",
  splitKeys: "press Minus",
  hintKeys: "Ctrl+B, then Minus splits horizontally, new pane below",
  focusKey: "J",
  success:
    "That is the horizontal split: prefix+Minus stacked a new pane " +
    "below this one in the same tab, and prefix+X closed the focused " +
    "pane again. Vertical splits (prefix+V) divide the width, " +
    "horizontal splits divide the height, and prefix+H/J/K/L moves " +
    "focus in the matching direction.",
  wrongDirection: "right",
  wrongMessage:
    "A new pane opened to the right of the training pane. That is " +
    "the vertical split from the previous task (prefix, then V). " +
    "Close that pane (focus it, then prefix, then X) or keep it, " +
    "focus the training pane, and split it below instead with " +
    "prefix, then Minus.",
  besideMessage:
    "A new pane opened next to the training pane, but not below " +
    "it. Focus the training pane itself and split it below.",
});

interface NewTabBaseline {
  trainerTabId: string;
  trainerWorkspaceId: string;
  tabIds: string[];
  workspaceIds: string[];
  // Two-step task: first open a new tab, then close it. The checker
  // records the new tab's id once it has seen it, so its later
  // disappearance can be graded as the closing step.
  newTabId: string | null;
}

const newTabAndClose: Task<NewTabBaseline> = {
  id: "new-tab-and-close",
  steps: 2,
  title: "Open a new tab and close it",
  needs: ["layout", "tabs", "workspaces"],
  instructions: [
    "Step 1: open a new tab in this workspace. Step 2: close that tab again.",
    "",
    "With the default keybindings: press the prefix key (Ctrl+B), let go, then press C to open the tab. Herdr switches you into the new tab; press prefix, then Shift+X to close the focused tab. A tab is a separate pane layout inside the same workspace, so everything here keeps running while you are away.",
  ],
  hint: [
    "Prefix, then C opens a tab; prefix, then Shift+X closes the focused tab. Prefix, then P goes to the previous tab and prefix, then N to the next, and clicking the tab labels in the tab bar also works. If you remapped these bindings, use your own keys; what counts is the new tab opening and then closing.",
  ],
  success:
    "That is the tab round trip: prefix+C opened a new tab with its " +
    "own pane layout inside this workspace, and prefix+Shift+X " +
    "closed the focused tab again. Prefix+P / prefix+N (or clicking " +
    "the tab bar) moves between tabs without disturbing what runs " +
    "in either, and closing a tab closes every pane in it, so check " +
    "which tab is focused first.",

  baseline(snapshot) {
    return {
      trainerTabId: snapshot.layout?.tab_id ?? "",
      trainerWorkspaceId: snapshot.layout?.workspace_id ?? "",
      tabIds: (snapshot.tabs ?? []).map((tab) => tab.tab_id),
      workspaceIds: (snapshot.workspaces ?? []).map(
        (workspace) => workspace.workspace_id,
      ),
      newTabId: null,
    };
  },

  check(baseline, snapshot) {
    const tabs = snapshot.tabs ?? [];

    // Step 2: the tab that opened must be closed again.
    if (baseline.newTabId !== null) {
      if (!tabs.some((tab) => tab.tab_id === baseline.newTabId)) {
        return { status: "done", message: "New tab opened, then closed." };
      }
      return {
        status: "waiting",
        message:
          "Step 1 done: the new tab is open. Now close it: focus it " +
          "(prefix, then N from here, or click its label) and press " +
          "prefix, then Shift+X.",
      };
    }

    const knownTabs = new Set(baseline.tabIds);
    const newTabs = tabs.filter((tab) => !knownTabs.has(tab.tab_id));
    const newTabsHere = newTabs.filter(
      (tab) => tab.workspace_id === baseline.trainerWorkspaceId,
    );

    if (newTabsHere.length > 0) {
      baseline.newTabId = (newTabsHere[0] as (typeof newTabsHere)[number]).tab_id;
      return {
        status: "waiting",
        message:
          "Step 1 done: the new tab is open. Now close it: focus it " +
          "(prefix, then N from here, or click its label) and press " +
          "prefix, then Shift+X.",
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
          "here and open a tab with prefix, then C.",
      };
    }
    if (newTabs.length > 0) {
      return {
        status: "wrong",
        message:
          "A new tab appeared, but in a different workspace. Switch " +
          "back to the workspace that holds the training pane and " +
          "open the tab there.",
      };
    }
    return { status: "waiting", message: "Watching for a new tab..." };
  },
};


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

interface TabNavigationBaseline {
  trainerTabId: string;
  trainerWorkspaceId: string;
  tabIds: string[];
  workspaceIds: string[];
  // Four-step task, graded as a state machine over the current tab:
  // 0 open a new tab, 1 navigate back to the origin (training) tab,
  // 2 navigate back to the new tab, 3 close the new tab.
  step: 0 | 1 | 2 | 3;
  newTabId: string | null;
}

const tabNavigation: Task<TabNavigationBaseline> = {
  id: "tab-navigation",
  steps: 4,
  title: "Open a tab, go back, return, and close it",
  needs: ["layout", "tabs", "workspaces"],
  instructions: [
    "Step 1: open a new tab in this workspace. Step 2: navigate back to this origin tab. Step 3: navigate back to the new tab. Step 4: close the new tab.",
    "",
    "With the default keybindings: prefix (Ctrl+B), then C opens the tab and switches you into it. Prefix, then P goes to the previous tab, prefix, then N to the next tab, and prefix, then Shift+X closes the focused tab. Clicking the tab labels in the tab bar also navigates.",
  ],
  hint: [
    "The sequence is prefix+C, prefix+P, prefix+N, prefix+Shift+X. If you remapped these bindings, use your own keys; what counts is the order of tabs you visit and the new tab closing at the end. Press prefix+? to see your active bindings.",
  ],
  success:
    "That is tab navigation: prefix+C opened a tab, prefix+P and " +
    "prefix+N moved between the previous and next tab without " +
    "disturbing what runs in either, and prefix+Shift+X closed the " +
    "focused tab. Tabs keep their own pane layouts, so you can leave " +
    "work running in one tab and come back to it exactly as it was.",

  baseline(snapshot) {
    return {
      trainerTabId: snapshot.layout?.tab_id ?? "",
      trainerWorkspaceId: snapshot.layout?.workspace_id ?? "",
      tabIds: (snapshot.tabs ?? []).map((tab) => tab.tab_id),
      workspaceIds: (snapshot.workspaces ?? []).map(
        (workspace) => workspace.workspace_id,
      ),
      step: 0,
      newTabId: null,
    };
  },

  check(baseline, snapshot) {
    const tabs = snapshot.tabs ?? [];
    const current = currentTabId(snapshot);
    const newTabExists =
      baseline.newTabId !== null &&
      tabs.some((tab) => tab.tab_id === baseline.newTabId);

    if (baseline.step === 3) {
      if (!newTabExists) {
        return {
          status: "done",
          message: "Opened, navigated back and forth, then closed.",
        };
      }
      return {
        status: "waiting",
        message:
          "Step 3 done: you are back on the new tab. Now step 4: " +
          "close it with prefix, then Shift+X.",
      };
    }

    if (baseline.step === 2) {
      if (!newTabExists) {
        baseline.step = 0;
        baseline.newTabId = null;
        return {
          status: "wrong",
          message:
            "The new tab was closed before step 3, navigating back " +
            "to it. Start the sequence again: open a new tab with " +
            "prefix, then C.",
        };
      }
      if (current === baseline.newTabId) {
        baseline.step = 3;
        return {
          status: "waiting",
          message:
            "Step 3 done: you are back on the new tab. Now step 4: " +
            "close it with prefix, then Shift+X.",
        };
      }
      return {
        status: "waiting",
        message:
          "Step 2 done: you are back on the origin tab. Now step 3: " +
          "navigate back to the new tab with prefix, then N, or " +
          "click its label in the tab bar.",
      };
    }

    if (baseline.step === 1) {
      if (!newTabExists) {
        baseline.step = 0;
        baseline.newTabId = null;
        return {
          status: "wrong",
          message:
            "The new tab was closed before step 2, navigating back " +
            "to the origin tab. Start the sequence again: open a new " +
            "tab with prefix, then C.",
        };
      }
      if (current === baseline.trainerTabId) {
        baseline.step = 2;
        return {
          status: "waiting",
          message:
            "Step 2 done: you are back on the origin tab. Now step 3: " +
            "navigate back to the new tab with prefix, then N, or " +
            "click its label in the tab bar.",
        };
      }
      return {
        status: "waiting",
        message:
          "Step 1 done: the new tab is open. Now step 2: navigate " +
          "back to the origin tab with prefix, then P, or click its " +
          "label in the tab bar.",
      };
    }

    const knownTabs = new Set(baseline.tabIds);
    const newTabs = tabs.filter((tab) => !knownTabs.has(tab.tab_id));
    const newTabsHere = newTabs.filter(
      (tab) => tab.workspace_id === baseline.trainerWorkspaceId,
    );
    if (newTabsHere.length > 0) {
      baseline.newTabId = (newTabsHere[0] as (typeof newTabsHere)[number]).tab_id;
      baseline.step = 1;
      return {
        status: "waiting",
        message:
          "Step 1 done: the new tab is open. Now step 2: navigate " +
          "back to the origin tab with prefix, then P, or click its " +
          "label in the tab bar.",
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
          "here and open a tab with prefix, then C.",
      };
    }
    if (newTabs.length > 0) {
      return {
        status: "wrong",
        message:
          "A new tab appeared, but in a different workspace. Switch " +
          "back to the workspace that holds the training pane and " +
          "open the tab there.",
      };
    }
    return { status: "waiting", message: "Watching for a new tab..." };
  },
};

// The time target for a task: one second per step.
export function targetMs(task: { steps: number }): number {
  return task.steps * 1000;
}

interface TabSplitBaseline {
  trainerWorkspaceId: string;
  tabIds: string[];
  workspaceIds: string[];
  // Three-step task: 0 open a new tab, 1 split a pane in it
  // vertically, 2 close the tab (which closes both panes at once).
  step: 0 | 1 | 2;
  newTabId: string | null;
}

const tabSplitAndClose: Task<TabSplitBaseline> = {
  id: "tab-split-and-close",
  steps: 3,
  title: "Open a tab, split vertically, and close the tab",
  needs: ["layout", "layouts", "tabs", "workspaces"],
  instructions: [
    "Step 1: open a new tab in this workspace. Step 2: split the pane in the new tab vertically, so two panes sit side by side. Step 3: close the tab.",
    "",
    "With the default keybindings: prefix (Ctrl+B), then C opens the tab and switches you into it. Prefix, then V splits vertically (side by side, after the vertical dividing line). Prefix, then Shift+X closes the focused tab, and closing a tab closes every pane in it at once, so neither pane needs closing first.",
  ],
  hint: [
    "The sequence is prefix+C, prefix+V, prefix+Shift+X. If you remapped these bindings, use your own keys; what counts is the new tab, the side-by-side panes inside it, and the tab closing. Press prefix+? to see your active bindings.",
  ],
  success:
    "That combines the pieces: prefix+C opened a tab, prefix+V split " +
    "its pane vertically, and prefix+Shift+X closed the whole tab " +
    "with both panes in one go. Closing a tab is the fast way to " +
    "tear down a layout you no longer need, so check which tab is " +
    "focused before you press it.",

  baseline(snapshot) {
    return {
      trainerWorkspaceId: snapshot.layout?.workspace_id ?? "",
      tabIds: (snapshot.tabs ?? []).map((tab) => tab.tab_id),
      workspaceIds: (snapshot.workspaces ?? []).map(
        (workspace) => workspace.workspace_id,
      ),
      step: 0,
      newTabId: null,
    };
  },

  check(baseline, snapshot) {
    const tabs = snapshot.tabs ?? [];
    const tabExists =
      baseline.newTabId !== null &&
      tabs.some((tab) => tab.tab_id === baseline.newTabId);

    if (baseline.step === 2) {
      if (!tabExists) {
        return {
          status: "done",
          message: "New tab opened, split vertically, then closed.",
        };
      }
      const panes = snapshot.layouts?.[baseline.newTabId as string]?.panes ?? [];
      if (panes.length < 2) {
        baseline.step = 1;
        return {
          status: "waiting",
          message:
            "The split pane is gone, so the tab has one pane again. " +
            "Split it vertically (prefix, then V), then close the tab.",
        };
      }
      return {
        status: "waiting",
        message:
          "Steps 1 and 2 done: the new tab has side-by-side panes. " +
          "Now close the tab: focus it and press prefix, then Shift+X.",
      };
    }

    if (baseline.step === 1) {
      if (!tabExists) {
        baseline.step = 0;
        baseline.newTabId = null;
        return {
          status: "wrong",
          message:
            "The new tab closed before it was split, so the sequence " +
            "starts again: open a new tab (prefix, then C), split its " +
            "pane vertically (prefix, then V), then close the tab " +
            "(prefix, then Shift+X).",
        };
      }
      const panes = snapshot.layouts?.[baseline.newTabId as string]?.panes ?? [];
      if (panes.length >= 2) {
        let sideBySide = false;
        let stacked = false;
        for (const a of panes) {
          for (const b of panes) {
            if (a === b) continue;
            const direction = relativeDirection(a.rect, b.rect);
            if (direction === "right" || direction === "left") sideBySide = true;
            if (direction === "below" || direction === "above") stacked = true;
          }
        }
        if (sideBySide) {
          baseline.step = 2;
          return {
            status: "waiting",
            message:
              "Steps 1 and 2 done: the new tab has side-by-side panes. " +
              "Now close the tab: focus it and press prefix, then Shift+X.",
          };
        }
        if (stacked) {
          return {
            status: "wrong",
            message:
              "That split horizontally, so the panes are stacked. " +
              "This task wants a vertical split, side by side: close " +
              "the extra pane (prefix, then X) and split with prefix, " +
              "then V.",
          };
        }
      }
      return {
        status: "waiting",
        message:
          "Step 1 done: the new tab is open. Now split its pane " +
          "vertically: focus the new tab and press prefix, then V.",
      };
    }

    const knownTabs = new Set(baseline.tabIds);
    const newTabs = tabs.filter((tab) => !knownTabs.has(tab.tab_id));
    const newTabsHere = newTabs.filter(
      (tab) => tab.workspace_id === baseline.trainerWorkspaceId,
    );
    if (newTabsHere.length > 0) {
      baseline.newTabId = (newTabsHere[0] as (typeof newTabsHere)[number]).tab_id;
      baseline.step = 1;
      return {
        status: "waiting",
        message:
          "Step 1 done: the new tab is open. Now split its pane " +
          "vertically: focus the new tab and press prefix, then V.",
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
          "here and open a tab with prefix, then C.",
      };
    }
    if (newTabs.length > 0) {
      return {
        status: "wrong",
        message:
          "A new tab appeared, but in a different workspace. Switch " +
          "back to the workspace that holds the training pane and " +
          "open the tab there.",
      };
    }
    return { status: "waiting", message: "Watching for a new tab..." };
  },
};


// Task 0: the keybinds dialog. The dialog is a client-side overlay;
// Herdr builds with client overlay reporting (Michael's fork) expose
// it through `herdr client overlay`, and then this task is graded on
// observed state like every other. On Herdr without that reporting
// the snapshot overlay is undefined and the trainer falls back to
// Enter confirmation (handled in trainer.tsx).
interface KeybindsBaseline {
  seenOpen: boolean;
}

const keybindsDialog: Task<KeybindsBaseline> = {
  id: "keybinds-dialog",
  title: "Open the keybinds dialog and close it",
  steps: 2,
  needs: ["overlay"],
  instructions: [
    "Step 1: open the keybinds dialog. Step 2: close it again.",
    "",
    "With the default keybindings: press the prefix key (Ctrl+B), let go, then ? to open the dialog. It lists every keybinding Herdr currently uses, and you can scroll it with the arrow keys or search it with /. Press Esc to close it.",
  ],
  hint: [
    "Prefix first (Ctrl+B, let go), then ?. The ? needs Shift on most layouts, and that is fine: Herdr expects it.",
    "Esc closes the dialog.",
  ],
  success:
    "That dialog is the answer to every 'which key was that?' question from now on: prefix, then ?, whenever you are unsure.",
  baseline() {
    return { seenOpen: false };
  },
  check(baseline, snapshot) {
    if (snapshot.overlay === undefined) {
      return {
        status: "waiting",
        message:
          "This Herdr does not report the dialog, so: open it " +
          "(prefix, then ?), close it (Esc), then press Enter here.",
      };
    }
    if (snapshot.overlay === "help") {
      baseline.seenOpen = true;
      return {
        status: "waiting",
        message: "Step 1 done: the keybinds dialog is open. Now close it with Esc.",
      };
    }
    if (baseline.seenOpen) {
      return { status: "done", message: "Keybinds dialog opened, then closed." };
    }
    return {
      status: "waiting",
      message: "Watching for the keybinds dialog (prefix, then ?)...",
    };
  },
};

export const tasks: AnyTask[] = [
  keybindsDialog,
  splitRight,
  splitDown,
  newTabAndClose,
  tabNavigation,
  tabSplitAndClose,
];

export function taskById(id: string): AnyTask | null {
  return tasks.find((task) => task.id === id) ?? null;
}
