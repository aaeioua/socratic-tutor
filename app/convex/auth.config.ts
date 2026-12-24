export default { providers: [{ type: 'customJwt', applicationID: 'tutor', issuer: 'https://app.tutor.internal', jwks: process.env.JWKS!, algorithm: 'ES256' }] }
