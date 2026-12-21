// Plugin actions declared in herdr-plugin.toml.
//
//   start           open the trainer pane, split to the right of the
//                   current pane and focused, so the task is visible
//                   while the user works in the same tab
//   start-here      run the trainer in the invoking pane itself when
//                   that pane is at a shell prompt; otherwise fall back
//                   to the split pane (see start-here.ts)
//   reset-progress  forget which tasks have been completed
import { join } from "node:path";
import { runHerdr, runHerdrVoid } from "./herdr.js";
import { resetProgress, stateDir } from "./progress.js";
import { assessPane, buildTrainerCommand, } from "./start-here.js";
const env = process.env;
const action = process.argv[2];
function openTrainerSplit() {
    const args = [
        "plugin",
        "pane",
        "open",
        "--plugin",
        "mbanucu.training",
        "--entrypoint",
        "trainer",
        "--placement",
        "split",
        "--direction",
        "right",
        "--focus",
    ];
    // A split pane targets an existing pane; passing --workspace as well
    // is rejected, so only pass it when there is no target pane.
    if (env.HERDR_PANE_ID) {
        args.push("--target-pane", env.HERDR_PANE_ID);
    }
    else if (env.HERDR_WORKSPACE_ID) {
        args.push("--workspace", env.HERDR_WORKSPACE_ID);
    }
    runHerdr(args, env);
}
function notify(body) {
    try {
        runHerdr(["notification", "show", "Herdr Training", "--body", body], env);
    }
    catch {
        // A failed notification must not fail the action.
    }
}
function startHere() {
    const paneId = env.HERDR_PANE_ID;
    if (!paneId) {
        openTrainerSplit();
        return;
    }
    const result = runHerdr(["pane", "process-info", "--pane", paneId], env);
    const assessment = assessPane(result.process_info);
    if (assessment.kind === "busy") {
        openTrainerSplit();
        notify(`Opened in a split pane because this pane is busy (${assessment.foreground}).`);
        return;
    }
    const pluginRoot = env.HERDR_PLUGIN_ROOT || process.cwd();
    const command = buildTrainerCommand({
        nodePath: process.execPath,
        trainerPath: join(pluginRoot, "dist", "trainer.js"),
        paneId,
        stateDir: stateDir(env),
    });
    if (!command) {
        openTrainerSplit();
        notify("Opened in a split pane because the plugin path cannot be quoted safely.");
        return;
    }
    runHerdrVoid(["pane", "run", paneId, command], env);
}
try {
    if (action === "start") {
        openTrainerSplit();
    }
    else if (action === "start-here") {
        startHere();
    }
    else if (action === "reset-progress") {
        resetProgress(env);
        console.log("Herdr training progress reset.");
    }
    else {
        console.error(`unknown action: ${action ?? "(none)"}`);
        process.exit(1);
    }
}
catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
}
