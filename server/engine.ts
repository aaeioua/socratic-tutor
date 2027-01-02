import fs from "node:fs";

/** What the Learner runs Compose with. Podman puts this file in every container, and Docker doesn't. */
export const ENGINE = fs.existsSync("/run/.containerenv") ? "podman" : "docker";

/** Whether Claude Code is in this build, as in a private one. The published one goes without. */
export const isPrivate = fs.existsSync("node_modules/@anthropic-ai/claude-agent-sdk");

/** Starts the version that is in the app's folder now. Without the last part, Podman keeps a private build's old container. */
export const START_COMMAND = `${ENGINE} compose up -d${isPrivate ? " --build --force-recreate" : ""}`;
