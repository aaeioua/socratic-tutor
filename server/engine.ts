import fs from "node:fs";

/** What the Learner runs Compose with. Podman puts this file in every container, and Docker doesn't. */
export const ENGINE = fs.existsSync("/run/.containerenv") ? "podman" : "docker";
