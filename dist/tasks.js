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
function overlap(aStart, aLength, bStart, bLength) {
    return Math.min(aStart + aLength, bStart + bLength) - Math.max(aStart, bStart);
}
// Where is `rect` relative to `anchor`? Returns null when the two are not
// adjacent in any direction.
export function relativeDirection(anchor, rect) {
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
// Tasks 1 and 2 are the same two-step shape in the two split
// directions: split the training pane, then close the new pane again.
function splitTask(options) {
    const step1Done = `Step 1 done: the new pane is ${options.place}. Now close it: ` +
        `focus it (prefix+${options.focusKey} from here, if focus is not ` +
        "already there) and press prefix, then X.";
    return {
        id: options.id,
        title: options.title,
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
            const trainer = panes.find((pane) => pane.pane_id === baseline.trainerPaneId);
            if (!trainer) {
                return {
                    status: "waiting",
                    message: "The training pane is not in this tab's layout right now. " +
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
            const directions = newPanes.map((pane) => relativeDirection(trainer.rect, pane.rect));
            const wantedIndex = directions.indexOf(options.direction);
            if (wantedIndex !== -1) {
                baseline.splitPaneId = newPanes[wantedIndex].pane_id;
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
                message: "A new pane appeared in this tab, but not directly beside " +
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
    success: "That is the vertical split: prefix+V split this pane so two " +
        "panes sat side by side in one tab, each running its own program, " +
        "and prefix+X closed the focused one again. Remember that " +
        "prefix+X closes whichever pane is focused, without asking, so " +
        "check the focus first when a pane has work in it you want to " +
        "keep; prefix+H/J/K/L moves focus between panes.",
    wrongDirection: "below",
    wrongMessage: "A new pane opened below the training pane. That is the " +
        "horizontal split (prefix, then Minus by default), which is " +
        "the next task. " +
        "Close that pane (focus it, then prefix, then X) or keep it, " +
        "focus the training pane, and split it to the right instead.",
    besideMessage: "A new pane opened next to the training pane, but not on its " +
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
    success: "That is the horizontal split: prefix+Minus stacked a new pane " +
        "below this one in the same tab, and prefix+X closed the focused " +
        "pane again. Vertical splits (prefix+V) divide the width, " +
        "horizontal splits divide the height, and prefix+H/J/K/L moves " +
        "focus in the matching direction.",
    wrongDirection: "right",
    wrongMessage: "A new pane opened to the right of the training pane. That is " +
        "the vertical split from the previous task (prefix, then V). " +
        "Close that pane (focus it, then prefix, then X) or keep it, " +
        "focus the training pane, and split it below instead with " +
        "prefix, then Minus.",
    besideMessage: "A new pane opened next to the training pane, but not below " +
        "it. Focus the training pane itself and split it below.",
});
const newTabAndClose = {
    id: "new-tab-and-close",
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
    success: "That is the tab round trip: prefix+C opened a new tab with its " +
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
            workspaceIds: (snapshot.workspaces ?? []).map((workspace) => workspace.workspace_id),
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
                message: "Step 1 done: the new tab is open. Now close it: focus it " +
                    "(prefix, then N from here, or click its label) and press " +
                    "prefix, then Shift+X.",
            };
        }
        const knownTabs = new Set(baseline.tabIds);
        const newTabs = tabs.filter((tab) => !knownTabs.has(tab.tab_id));
        const newTabsHere = newTabs.filter((tab) => tab.workspace_id === baseline.trainerWorkspaceId);
        if (newTabsHere.length > 0) {
            baseline.newTabId = newTabsHere[0].tab_id;
            return {
                status: "waiting",
                message: "Step 1 done: the new tab is open. Now close it: focus it " +
                    "(prefix, then N from here, or click its label) and press " +
                    "prefix, then Shift+X.",
            };
        }
        const knownWorkspaces = new Set(baseline.workspaceIds);
        const newWorkspaces = (snapshot.workspaces ?? []).filter((workspace) => !knownWorkspaces.has(workspace.workspace_id));
        if (newWorkspaces.length > 0) {
            return {
                status: "wrong",
                message: "That created a new workspace, not a new tab. A workspace is " +
                    "a whole separate set of tabs (prefix, then Shift+N by " +
                    "default); a tab lives inside this workspace. Switch back " +
                    "here and open a tab with prefix, then C.",
            };
        }
        if (newTabs.length > 0) {
            return {
                status: "wrong",
                message: "A new tab appeared, but in a different workspace. Switch " +
                    "back to the workspace that holds the training pane and " +
                    "open the tab there.",
            };
        }
        return { status: "waiting", message: "Watching for a new tab..." };
    },
};
export const tasks = [splitRight, splitDown, newTabAndClose];
export function taskById(id) {
    return tasks.find((task) => task.id === id) ?? null;
}
