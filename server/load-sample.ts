#!/usr/bin/env node
// Adds the sample Project: podman compose exec app load-sample
// Each time it runs, it adds another one.
import fs from "node:fs";
import { convex, CONVEX_URL } from "./convex.ts";

process.chdir(`${import.meta.dirname}/..`);

// Convex gives its own address for itself, which only it can use.
const { pathname, search } = new URL(JSON.parse(await convex(["run", "sample:uploadUrl"])) as string);
const sent = await fetch(`${CONVEX_URL}${pathname}${search}`, {
  method: "POST",
  headers: { "Content-Type": "application/pdf" },
  body: fs.readFileSync("sample/judson.pdf"),
});
if (!sent.ok) throw new Error(`Convex didn't take the book: ${sent.status}`);

const { storageId } = (await sent.json()) as { storageId: string };
const sample = JSON.parse(fs.readFileSync("sample/judson.json", "utf8")) as { name: string };
// Linux takes 128 KB in one argument, and this has about 90.
await convex(["run", "sample:load", JSON.stringify({ file: storageId, ...sample })]);
console.log(`The Project "${sample.name}" is in the app now.`);
