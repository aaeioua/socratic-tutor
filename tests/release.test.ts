import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { expect, test } from "vitest";
import { version } from "../package.json";

const check = (tag: string) => spawnSync("sh", ["scripts/release.sh", "check", tag], { encoding: "utf8" });

test("only the tag with the version of the app may be published", () => {
  expect(check(`v${version}`)).toMatchObject({ status: 0, stderr: "" });
  for (const tag of ["v99.0.0", version, `v${version}-rc.1`]) {
    expect(check(tag)).toMatchObject({ status: 1, stderr: `The tag is ${tag}, but package.json has version ${version}.\n` });
  }
});

test("a change to anything that goes into the image builds and tests it on GitHub", () => {
  const workflow = fs.readFileSync(".github/workflows/images.yml", "utf8");
  const inImage = [...fs.readFileSync(".dockerignore", "utf8").matchAll(/^!(.+)$/gm)].map(([, name]) => name!);
  expect(inImage).toContain("src");
  const missing = inImage.filter((name) => !workflow.includes(`      - ${fs.statSync(name).isDirectory() ? `${name}/**` : name}\n`));
  expect(missing).toEqual([]);
});
