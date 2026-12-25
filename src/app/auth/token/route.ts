import { importJWK, SignJWT } from "jose";
import type { JWK } from "jose";
import { provider } from "../../../../convex/auth.config";
import { fieldsOf, sure } from "../../../../convex/checks";

/**
 * Signs the Learner in for two minutes. There is no password yet: whoever can
 * reach the app is the Learner. compose.yaml opens it to this computer only.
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
