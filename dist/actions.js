// Plugin actions declared in herdr-plugin.toml.
//
//   start           open the trainer pane, split to the right of the
//                   current pane and focused, so the task is visible
//                   while the user works in the same tab
//   reset-progress  forget which tasks have been completed
import { runHerdr } from "./herdr.js";
import { resetProgress } from "./progress.js";
const env = process.env;
const action = process.argv[2];
try {
    if (action === "start") {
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
