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
const splitRight = {
    id: "split-right",
    title: "Split a pane to the right",
    needs: ["layout"],
    instructions: [
        "Split this training pane so that a new pane opens directly to its right.",
        "",
        "With the default keybindings: press the prefix key (Ctrl+B), let go, then press V. The prefix tells Herdr that the next key is a command for Herdr itself instead of input for the program in the pane.",
    ],
    hint: [
        "Ctrl+B, then V. If you remapped the prefix or the split binding, use your own keys instead; what counts is the new pane on the right, not which keys produced it. Press prefix+? to see your active bindings.",
    ],
    success: "That is a split: two panes side by side in one tab, each running " +
        "its own program. Splitting normally moves focus into the new pane, " +
        "so typing goes there; prefix+H/J/K/L moves focus between panes.",
    baseline(snapshot, context) {
        return {
            trainerPaneId: context.trainerPaneId,
            paneIds: (snapshot.layout?.panes ?? []).map((pane) => pane.pane_id),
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
        if (newPanes.length === 0) {
            return { status: "waiting", message: "Watching for a new pane..." };
        }
        const directions = newPanes.map((pane) => relativeDirection(trainer.rect, pane.rect));
        if (directions.includes("right")) {
            return { status: "done", message: "New pane directly to the right." };
        }
        if (directions.includes("below")) {
            return {
                status: "wrong",
                message: "A new pane opened below the training pane. That is a split " +
                    "down (prefix, then Minus by default). Close that pane or keep " +
                    "it, focus the training pane, and split it to the right instead.",
            };
        }
        if (directions.includes("left") || directions.includes("above")) {
            return {
                status: "wrong",
                message: "A new pane opened next to the training pane, but not on its " +
                    "right side. Focus the training pane itself and split it to " +
                    "the right.",
            };
        }
        return {
            status: "wrong",
            message: "A new pane appeared in this tab, but not directly beside the " +
                "training pane. Focus the training pane itself, then split it " +
                "to the right.",
        };
    },
};
export const tasks = [splitRight];
export function taskById(id) {
    return tasks.find((task) => task.id === id) ?? null;
}
