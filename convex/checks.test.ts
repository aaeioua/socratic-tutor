import { expect, test } from "vitest";
import { fieldsOf, sure } from "./checks";

test("gives the fields of an object, and refuses anything else", () => {
  expect(fieldsOf(JSON.parse('{"token": "a"}'))).toEqual({ token: "a" });
  for (const json of ["null", '"text"', "3"]) {
    expect(() => fieldsOf(JSON.parse(json))).toThrow("isn't an object");
  }
});

test("is sure of any value but a missing one", () => {
  expect([0, "", false].map(sure)).toEqual([0, "", false]);
  for (const missing of [null, undefined]) expect(() => sure(missing)).toThrow("missing");
});
