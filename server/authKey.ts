import { generateKeyPairSync, randomUUID } from "node:crypto";
import fs from "node:fs";
import { fieldsOf } from "../convex/checks.ts";

/** The key the app signs its tokens with. It is made on the first start and kept. */
export function loadAuthKey(file: string) {
  if (!fs.existsSync(file)) {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const key = { ...privateKey.export({ format: "jwk" }), kid: randomUUID(), alg: "ES256" };
    // Renamed into place, so that stopping halfway can't leave half a key.
    fs.writeFileSync(`${file}.new`, JSON.stringify(key), { mode: 0o600 });
    fs.renameSync(`${file}.new`, file);
  }
  const privateKey = fs.readFileSync(file, "utf8");
  const { d: _secret, ...publicKey } = fieldsOf(JSON.parse(privateKey));
  const keySet = Buffer.from(JSON.stringify({ keys: [publicKey] })).toString("base64");
  return {
    privateKey,
    /** What Convex checks the tokens with, as an address it needn't fetch. */
    publicKeys: `data:text/plain;charset=utf-8;base64,${keySet}`,
  };
}
