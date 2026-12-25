#!/usr/bin/env node
// Adds the sample Project: podman compose exec app load-sample
// Each time it runs, it adds another one.
import fs from "node:fs";
import { fieldsOf } from "../convex/checks.ts";
import { convex, CONVEX_URL } from "./convex.ts";

process.chdir(`${import.meta.dirname}/..`);

// Convex gives its own address for itself, which only it can use.
const { pathname, search } = new URL(String(JSON.parse(await convex(["run", "sample:uploadUrl"]))));
const sent = await fetch(`${CONVEX_URL}${pathname}${search}`, {
  method: "POST",
  headers: { "Content-Type": "application/pdf" },
  body: fs.readFileSync("sample/judson.pdf"),
});
if (!sent.ok) throw new Error(`Convex didn't take the book: ${sent.status}`);

const { storageId } = fieldsOf(await sent.json());
const sample = fieldsOf(JSON.parse(fs.readFileSync("sample/judson.json", "utf8")));
// Linux takes 128 KB in one argument, and this has about 90.
const loaded = await convex(["run", "sample:load", JSON.stringify({ file: storageId, ...sample })]);
const added = { file: storageId, source: JSON.parse(loaded) as unknown };
await convex(["run", "readText:placeSample", JSON.stringify(added)]);
console.log(`The Project "${String(sample.name)}" is in the app now.`);
