import assert from "node:assert/strict";
import test from "node:test";

import { relativeDirection, taskById } from "../dist/tasks.js";

const task = taskById("split-right");
const context = { trainerPaneId: "w1:p2" };

function pane(pane_id, x, y, width, height) {
  return { pane_id, focused: false, rect: { x, y, width, height } };
}

function snapshot(panes) {
  return {
    layout: {
      tab_id: "w1:t1",
      workspace_id: "w1",
      focused_pane_id: "w1:p2",
      zoomed: false,
      panes,
    },
  };
}

// The user pane on the left, the trainer split to its right: the state
// the task starts in.
const start = snapshot([
  pane("w1:p1", 0, 0, 60, 40),
  pane("w1:p2", 60, 0, 60, 40),
]);
const baseline = task.baseline(start, context);

test("relativeDirection finds adjacent panes and ignores distant ones", () => {
  const anchor = { x: 60, y: 0, width: 60, height: 40 };
  assert.equal(relativeDirection(anchor, { x: 120, y: 0, width: 30, height: 40 }), "right");
  assert.equal(relativeDirection(anchor, { x: 0, y: 0, width: 60, height: 40 }), "left");
  assert.equal(relativeDirection(anchor, { x: 60, y: 40, width: 60, height: 20 }), "below");
  assert.equal(relativeDirection(anchor, { x: 60, y: -20, width: 60, height: 20 }), "above");
  assert.equal(relativeDirection(anchor, { x: 200, y: 0, width: 30, height: 40 }), null);
  // Adjacent in x but with no vertical overlap is not "to the right".
  assert.equal(relativeDirection(anchor, { x: 120, y: 40, width: 30, height: 20 }), null);
});

test("no new pane yet means waiting", () => {
  assert.equal(task.check(baseline, start).status, "waiting");
});

test("splitting right is step 1, closing the new pane completes", () => {
  const own = task.baseline(start, context);
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 30, 40),
    pane("w1:p3", 90, 0, 30, 40),
  ]);
  const step1 = task.check(own, after);
  assert.equal(step1.status, "waiting");
  assert.match(step1.message, /Step 1 done/);
  assert.match(step1.message, /prefix, then X/);
  // Still open: still waiting, not done.
  assert.equal(task.check(own, after).status, "waiting");
  // Closed again: the layout is back to the start, and that completes.
  assert.equal(task.check(own, start).status, "done");
});

test("closing a different pane does not complete step 2", () => {
  const own = task.baseline(start, context);
  const split = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 30, 40),
    pane("w1:p3", 90, 0, 30, 40),
  ]);
  assert.equal(task.check(own, split).status, "waiting");
  const otherClosed = snapshot([
    pane("w1:p2", 0, 0, 60, 40),
    pane("w1:p3", 60, 0, 60, 40),
  ]);
  assert.equal(task.check(own, otherClosed).status, "waiting");
});

test("splitting down is graded wrong with an explanation", () => {
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 60, 20),
    pane("w1:p3", 60, 20, 60, 20),
  ]);
  const verdict = task.check(baseline, after);
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /below/);
});

test("splitting a different pane is not silently accepted", () => {
  const after = snapshot([
    pane("w1:p1", 0, 0, 30, 40),
    pane("w1:p3", 30, 0, 30, 40),
    pane("w1:p2", 60, 0, 60, 40),
  ]);
  const verdict = task.check(baseline, after);
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /training pane itself/);
});

test("a wrong split followed by a correct split still completes", () => {
  const own = task.baseline(start, context);
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 30, 20),
    pane("w1:p3", 60, 20, 60, 20),
    pane("w1:p4", 90, 0, 30, 20),
  ]);
  assert.equal(task.check(own, after).status, "waiting");
  const closed = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 60, 20),
    pane("w1:p3", 60, 20, 60, 20),
  ]);
  assert.equal(task.check(own, closed).status, "done");
});

test("closing the wrong pane returns to waiting", () => {
  const wrong = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 60, 20),
    pane("w1:p3", 60, 20, 60, 20),
  ]);
  assert.equal(task.check(baseline, wrong).status, "wrong");
  assert.equal(task.check(baseline, start).status, "waiting");
});

const downTask = taskById("split-down");

test("task order is split right, split below, then tabs", async () => {
  const { tasks } = await import("../dist/tasks.js");
  assert.deepEqual(
    tasks.map((entry) => entry.id),
    ["keybinds-dialog", "split-right", "split-down", "new-tab-and-close", "tab-navigation", "tab-split-and-close"],
  );
  assert.match(tasks[0].title, /keybinds dialog/);
  assert.match(tasks[1].title, /vertically/);
  assert.match(tasks[2].title, /horizontally/);
  // One second per step: tasks 0-3 have two steps, task 4 has four,
  // task 5 has three.
  assert.deepEqual(
    tasks.map((entry) => entry.steps),
    [2, 2, 2, 2, 4, 3],
  );
});

test("splitting below is step 1 of task 2, closing completes it", () => {
  const own = downTask.baseline(start, context);
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 60, 20),
    pane("w1:p3", 60, 20, 60, 20),
  ]);
  const step1 = downTask.check(own, after);
  assert.equal(step1.status, "waiting");
  assert.match(step1.message, /Step 1 done/);
  assert.match(step1.message, /prefix\+J/);
  assert.equal(downTask.check(own, start).status, "done");
});

test("splitting right during task 2 is graded wrong with an explanation", () => {
  const own = downTask.baseline(start, context);
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 30, 40),
    pane("w1:p3", 90, 0, 30, 40),
  ]);
  const verdict = downTask.check(own, after);
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /vertical split/);
  assert.match(verdict.message, /Minus/);
});

const tabTask = taskById("new-tab-and-close");

function tabSnapshot({ tabs, workspaces }) {
  return {
    layout: {
      tab_id: "w1:t1",
      workspace_id: "w1",
      focused_pane_id: "w1:p2",
      zoomed: false,
      panes: [pane("w1:p1", 0, 0, 60, 40), pane("w1:p2", 60, 0, 60, 40)],
    },
    tabs,
    workspaces,
  };
}

const tabStart = tabSnapshot({
  tabs: [{ tab_id: "w1:t1", workspace_id: "w1", focused: true, label: "1" }],
  workspaces: [
    { workspace_id: "w1", focused: true, active_tab_id: "w1:t1", label: "main" },
  ],
});
test("tab task waits before anything happens", () => {
  const own = tabTask.baseline(tabStart, context);
  assert.equal(tabTask.check(own, tabStart).status, "waiting");
});

const tabOpened = tabSnapshot({
  tabs: [
    { tab_id: "w1:t1", workspace_id: "w1", focused: false, label: "1" },
    { tab_id: "w1:t2", workspace_id: "w1", focused: true, label: "2" },
  ],
  workspaces: [
    { workspace_id: "w1", focused: true, active_tab_id: "w1:t2", label: "main" },
  ],
});

test("opening a new tab is step 1, closing it completes task 3", () => {
  const own = tabTask.baseline(tabStart, context);
  const step1 = tabTask.check(own, tabOpened);
  assert.equal(step1.status, "waiting");
  assert.match(step1.message, /Step 1 done/);
  assert.match(step1.message, /Shift\+X/);
  // Switching back without closing does not complete it.
  const switchedBack = tabSnapshot({
    tabs: [
      { tab_id: "w1:t1", workspace_id: "w1", focused: true, label: "1" },
      { tab_id: "w1:t2", workspace_id: "w1", focused: false, label: "2" },
    ],
    workspaces: [
      { workspace_id: "w1", focused: true, active_tab_id: "w1:t1", label: "main" },
    ],
  });
  assert.equal(tabTask.check(own, switchedBack).status, "waiting");
  // Closed again: back to the start layout, and that completes.
  assert.equal(tabTask.check(own, tabStart).status, "done");
});

test("closing a different tab does not complete step 2", () => {
  const own = tabTask.baseline(tabStart, context);
  assert.equal(tabTask.check(own, tabOpened).status, "waiting");
  const otherClosed = tabSnapshot({
    tabs: [{ tab_id: "w1:t2", workspace_id: "w1", focused: true, label: "2" }],
    workspaces: [
      { workspace_id: "w1", focused: true, active_tab_id: "w1:t2", label: "main" },
    ],
  });
  assert.equal(tabTask.check(own, otherClosed).status, "waiting");
});

test("creating a workspace instead of a tab is graded wrong", () => {
  const own = tabTask.baseline(tabStart, context);
  const after = tabSnapshot({
    tabs: [
      { tab_id: "w1:t1", workspace_id: "w1", focused: true, label: "1" },
      { tab_id: "w2:t1", workspace_id: "w2", focused: true, label: "1" },
    ],
    workspaces: [
      { workspace_id: "w1", focused: false, active_tab_id: "w1:t1", label: "main" },
      { workspace_id: "w2", focused: true, active_tab_id: "w2:t1", label: "other" },
    ],
  });
  const verdict = tabTask.check(own, after);
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /new workspace, not a new tab/);
});

const navTask = taskById("tab-navigation");

function navSnapshot(activeTabId, includeNew = true) {
  return tabSnapshot({
    tabs: [
      { tab_id: "w1:t1", workspace_id: "w1", focused: activeTabId === "w1:t1", label: "1" },
      ...(includeNew
        ? [{ tab_id: "w1:t2", workspace_id: "w1", focused: activeTabId === "w1:t2", label: "2" }]
        : []),
    ],
    workspaces: [
      { workspace_id: "w1", focused: true, active_tab_id: activeTabId, label: "main" },
    ],
  });
}

test("task 4 walks open, back, return, close in order", () => {
  const own = navTask.baseline(tabStart, context);
  const step1 = navTask.check(own, navSnapshot("w1:t2"));
  assert.equal(step1.status, "waiting");
  assert.match(step1.message, /Step 1 done/);
  assert.match(step1.message, /prefix, then P/);
  const step2 = navTask.check(own, navSnapshot("w1:t1"));
  assert.equal(step2.status, "waiting");
  assert.match(step2.message, /Step 2 done/);
  assert.match(step2.message, /prefix, then N/);
  const step3 = navTask.check(own, navSnapshot("w1:t2"));
  assert.equal(step3.status, "waiting");
  assert.match(step3.message, /Step 3 done/);
  assert.match(step3.message, /Shift\+X/);
  assert.equal(navTask.check(own, navSnapshot("w1:t1", false)).status, "done");
});

test("closing the new tab early in task 4 restarts the sequence", () => {
  const own = navTask.baseline(tabStart, context);
  assert.equal(navTask.check(own, navSnapshot("w1:t2")).status, "waiting");
  const verdict = navTask.check(own, navSnapshot("w1:t1", false));
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /closed before step 2/);
  // And the sequence can be started again.
  assert.equal(navTask.check(own, navSnapshot("w1:t2")).status, "waiting");
});

test("task 4 does not complete by closing after only going back", () => {
  const own = navTask.baseline(tabStart, context);
  navTask.check(own, navSnapshot("w1:t2"));
  navTask.check(own, navSnapshot("w1:t1"));
  const verdict = navTask.check(own, navSnapshot("w1:t1", false));
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /closed before step 3/);
});

const tabSplitTask = taskById("tab-split-and-close");

function tabSplitSnapshot(newTabPanes) {
  const snap = navSnapshot("w1:t2", newTabPanes !== null);
  snap.layouts = {
    "w1:t1": snap.layout,
    ...(newTabPanes === null
      ? {}
      : {
          "w1:t2": {
            tab_id: "w1:t2",
            workspace_id: "w1",
            focused_pane_id: "w1:p3",
            zoomed: false,
            panes: newTabPanes,
          },
        }),
  };
  return snap;
}

test("task 5 walks open tab, split vertically, close tab", () => {
  const own = tabSplitTask.baseline(tabStart, context);
  const step1 = tabSplitTask.check(own, tabSplitSnapshot([pane("w1:p3", 0, 0, 120, 40)]));
  assert.equal(step1.status, "waiting");
  assert.match(step1.message, /Step 1 done/);
  const stacked = tabSplitTask.check(
    own,
    tabSplitSnapshot([pane("w1:p3", 0, 0, 120, 20), pane("w1:p4", 0, 20, 120, 20)]),
  );
  assert.equal(stacked.status, "wrong");
  assert.match(stacked.message, /split horizontally/);
  const step2 = tabSplitTask.check(
    own,
    tabSplitSnapshot([pane("w1:p3", 0, 0, 60, 40), pane("w1:p4", 60, 0, 60, 40)]),
  );
  assert.equal(step2.status, "waiting");
  assert.match(step2.message, /Steps 1 and 2 done/);
  assert.equal(tabSplitTask.check(own, tabSplitSnapshot(null)).status, "done");
});

test("closing the tab before splitting in task 5 restarts the sequence", () => {
  const own = tabSplitTask.baseline(tabStart, context);
  tabSplitTask.check(own, tabSplitSnapshot([pane("w1:p3", 0, 0, 120, 40)]));
  const verdict = tabSplitTask.check(own, tabSplitSnapshot(null));
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /closed before it was split/);
});

test("task 0 grades the observed dialog open then close", () => {
  const task = taskById("keybinds-dialog");
  const baseline = task.baseline({}, {});
  assert.equal(task.check(baseline, { overlay: null }).status, "waiting");
  const open = task.check(baseline, { overlay: "help" });
  assert.equal(open.status, "waiting");
  assert.match(open.message, /Step 1 done/);
  assert.equal(task.check(baseline, { overlay: null }).status, "done");
});

test("task 0 without overlay reporting waits for Enter confirmation", () => {
  const task = taskById("keybinds-dialog");
  const baseline = task.baseline({}, {});
  const verdict = task.check(baseline, {});
  assert.equal(verdict.status, "waiting");
  assert.match(verdict.message, /press Enter/);
});
