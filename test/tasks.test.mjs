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
    ["split-right", "split-down", "new-tab-and-back"],
  );
  assert.match(tasks[0].title, /vertically/);
  assert.match(tasks[1].title, /horizontally/);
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

const tabTask = taskById("new-tab-and-back");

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
const tabBaseline = tabTask.baseline(tabStart, context);

test("tab task waits before anything happens", () => {
  assert.equal(tabTask.check(tabBaseline, tabStart).status, "waiting");
});

test("new tab created but not yet switched back is half done", () => {
  const after = tabSnapshot({
    tabs: [
      { tab_id: "w1:t1", workspace_id: "w1", focused: false, label: "1" },
      { tab_id: "w1:t2", workspace_id: "w1", focused: true, label: "2" },
    ],
    workspaces: [
      { workspace_id: "w1", focused: true, active_tab_id: "w1:t2", label: "main" },
    ],
  });
  const verdict = tabTask.check(tabBaseline, after);
  assert.equal(verdict.status, "waiting");
  assert.match(verdict.message, /switch back/);
});

test("new tab plus switching back completes the task", () => {
  const after = tabSnapshot({
    tabs: [
      { tab_id: "w1:t1", workspace_id: "w1", focused: true, label: "1" },
      { tab_id: "w1:t2", workspace_id: "w1", focused: false, label: "2" },
    ],
    workspaces: [
      { workspace_id: "w1", focused: true, active_tab_id: "w1:t1", label: "main" },
    ],
  });
  assert.equal(tabTask.check(tabBaseline, after).status, "done");
});

test("creating a workspace instead of a tab is graded wrong", () => {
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
  const verdict = tabTask.check(tabBaseline, after);
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /new workspace, not a new tab/);
});

test("trainer tab staying active in its workspace does not fake a return", () => {
  // New tab exists here, but the user is looking at another workspace
  // whose active tab is not the training tab.
  const after = tabSnapshot({
    tabs: [
      { tab_id: "w1:t1", workspace_id: "w1", focused: true, label: "1" },
      { tab_id: "w1:t2", workspace_id: "w1", focused: false, label: "2" },
      { tab_id: "w2:t1", workspace_id: "w2", focused: true, label: "1" },
    ],
    workspaces: [
      { workspace_id: "w1", focused: false, active_tab_id: "w1:t1", label: "main" },
      { workspace_id: "w2", focused: true, active_tab_id: "w2:t1", label: "other" },
    ],
  });
  const withWorkspaceBaseline = {
    ...tabBaseline,
    tabIds: [...tabBaseline.tabIds, "w2:t1"],
    workspaceIds: [...tabBaseline.workspaceIds, "w2"],
  };
  assert.equal(tabTask.check(withWorkspaceBaseline, after).status, "waiting");
});
