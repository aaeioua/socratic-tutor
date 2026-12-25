import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import type { FunctionReference } from "convex/server";
import { ConvexError, jsonToConvex } from "convex/values";
import type { Value, ValidatorJSON } from "convex/values";
import { expect, test } from "vitest";
import schema from "./schema";

type PublicFunction = {
  isQuery?: true;
  isMutation?: true;
  isAction?: true;
  exportArgs: () => string;
};

// Like Convex, skips files with a second dot in their name, such as tests.
const files = import.meta.glob<Record<string, unknown>>([
  "./**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
  "!./_generated/**",
  "!./**/*.*.*",
]);

test("every public function refuses a caller who isn't signed in", async () => {
  const functions = await publicFunctions();
  expect(functions).not.toEqual([]);

  const failures: string[] = [];
  for (const [name, fn] of functions) {
    const outcome = await callSignedOut(name, fn);
    if (outcome !== "NOT_SIGNED_IN") failures.push(`${name}: ${outcome}`);
  }
  expect(failures).toEqual([]);
});

async function publicFunctions() {
  const found: [name: string, fn: PublicFunction][] = [];
  for (const [path, load] of Object.entries(files)) {
    const file = path.replace(/^\.\//, "").replace(/\.\w+$/, "");
    for (const [name, value] of Object.entries(await load())) {
      if (isPublicFunction(value)) found.push([`${file}:${name}`, value]);
    }
  }
  return found;
}

function isPublicFunction(value: unknown): value is PublicFunction {
  return typeof value === "function" && "isPublic" in value && value.isPublic === true;
}

/** Says how the call ended: the refusal's code, or what happened instead. */
async function callSignedOut(name: string, fn: PublicFunction): Promise<string> {
  const t = convexTest(schema);
  const args = sampleObject(JSON.parse(fn.exportArgs()) as ValidatorJSON);
  try {
    if (fn.isQuery) await t.query(reference<"query">(name), args);
    else if (fn.isMutation) await t.mutation(reference<"mutation">(name), args);
    else await t.action(reference<"action">(name), args);
  } catch (error) {
    if (error instanceof ConvexError) {
      const { code } = error.data as { code?: string };
      return code ?? "a ConvexError without a code";
    }
    return String(error);
  }
  return "answered";
}

function reference<Type extends "query" | "mutation" | "action">(name: string) {
  return makeFunctionReference<Type>(name) as FunctionReference<Type>;
}

/** A function without an args validator exports "any", which `{}` satisfies. */
function sampleObject(args: ValidatorJSON): Record<string, Value> {
  if (args.type !== "object") return {};
  return Object.fromEntries(
    Object.entries(args.value)
      .filter(([, field]) => !field.optional)
      .map(([name, field]) => [name, sample(field.fieldType)]),
  );
}

/** The simplest value that a validator accepts. */
function sample(validator: ValidatorJSON): Value {
  switch (validator.type) {
    case "null":
    case "any":
      return null;
    case "boolean":
      return false;
    case "number":
      return 0;
    case "bigint":
    case "commitTs":
      return 0n;
    case "string":
      return "";
    case "bytes":
      return new ArrayBuffer(0);
    case "literal":
      return jsonToConvex(validator.value);
    case "id":
      return `10001${validator.tableName}`;
    case "function":
      return "function://";
    case "array":
      return [];
    case "record":
      return {};
    case "object":
      return sampleObject(validator);
    case "union": {
      const [first] = validator.value;
      if (first) return sample(first);
      break;
    }
  }
  throw new Error(`No sample value for the validator ${JSON.stringify(validator)}`);
}
