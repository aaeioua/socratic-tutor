import fs from 'node:fs'; import { SignJWT, jwtVerify, importPKCS8, createLocalJWKSet } from 'jose'
export const secrets = () => JSON.parse(fs.readFileSync('/state/secrets.json', 'utf8'))
const ISS = 'https://app.tutor.internal'
export async function sign(aud: string, exp: string) { const s = secrets(); return new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: s.kid, typ: 'JWT' }).setSubject('learner').setIssuer(ISS).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(await importPKCS8(s.pem, 'ES256')) }
export async function check(token: string | undefined) { try { await jwtVerify(token!, createLocalJWKSet(secrets().jwks), { issuer: ISS, audience: 'session' }); return true } catch { return false } }
