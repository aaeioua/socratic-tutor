import { expect, test } from "vitest";
import { fieldsOf } from "./checks";

test("gives the fields of an object, and refuses anything else", () => {
  expect(fieldsOf(JSON.parse('{"token": "a"}'))).toEqual({ token: "a" });
  for (const json of ["null", '"text"', "3"]) {
    expect(() => fieldsOf(JSON.parse(json))).toThrow("isn't an object");
  }
});
