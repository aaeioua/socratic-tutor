# Socratic Tutor

A self-hosted AI tutor that teaches one person from their own material by asking before telling. There is no app to run yet.

## Working on the code

You need Node 22.12 or newer (odd-numbered versions such as 23 and 25 aren't supported). Install everything, including the commit hook:

```
npm ci
```

Check the code:

```
npm run check
```

This runs the TypeScript compiler, then the linter (Oxlint), then the tests (Vitest), and stops at the first that fails. It also runs before each commit or merge, and on GitHub after each push. The commit hook checks the files as they are on disk, including changes you haven't staged.
