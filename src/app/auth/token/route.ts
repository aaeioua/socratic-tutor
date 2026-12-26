import { importJWK, SignJWT } from "jose";
import type { JWK } from "jose";
import { provider } from "../../../../convex/auth.config";
import { fieldsOf, sure } from "../../../../convex/checks";

/**
 * Signs the Learner in for two minutes. Whoever gets here is the Learner:
 * server/door.ts asks for the password before, if there is one.
 */
export async function GET() {
  const key: JWK = fieldsOf(JSON.parse(sure(process.env.AUTH_PRIVATE_KEY)));
  const token = await new SignJWT()
    .setProtectedHeader({ alg: provider.algorithm, kid: key.kid, typ: "JWT" })
    .setSubject("learner")
    .setIssuer(provider.issuer)
    .setAudience(provider.applicationID)
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(await importJWK(key, provider.algorithm));
  return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
