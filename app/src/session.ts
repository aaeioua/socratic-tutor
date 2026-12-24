import fs from 'node:fs'; import crypto from 'node:crypto'; import { SignJWT, jwtVerify, importPKCS8, createLocalJWKSet } from 'jose'
export const secrets = () => JSON.parse(fs.readFileSync('/state/secrets.json', 'utf8'))
const ISS = 'https://app.tutor.internal'
export const pw = () => process.env.PASSWORD ?? ''
// Ties a sign-in to the password, so changing it signs every device out.
const stamp = () => crypto.createHmac('sha256', secrets().bridge).update(pw()).digest('hex').slice(0, 16)
export async function sign(aud: string, exp: string) { const s = secrets(); return new SignJWT({ pw: stamp() }).setProtectedHeader({ alg: 'ES256', kid: s.kid, typ: 'JWT' }).setSubject('learner').setIssuer(ISS).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(await importPKCS8(s.pem, 'ES256')) }
export async function check(token: string | undefined) { if (!pw()) return true; try { const { payload } = await jwtVerify(token!, createLocalJWKSet(secrets().jwks), { issuer: ISS, audience: 'session' }); return payload.pw === stamp() } catch { return false } }
