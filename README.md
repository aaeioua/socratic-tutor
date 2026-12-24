# Socratic Tutor

A self-hosted AI tutor that teaches one person from their own material by asking before telling.

It is at an early stage: you can create Projects, and nothing more yet.

## Running it

You need Podman with `podman-compose`, or Docker with Compose, and an internet connection for the first start. In this folder:

```
podman compose up -d
```

Then open <http://localhost:3000>. The first time, this builds the app, which takes about a minute. With Docker, use `docker` in place of `podman` here and below.

- **Another port**: put `PORT=4000`, for example, in a file named `.env` in this folder, and run the command again.
- **Updating**: get the new source, then run `podman compose up -d --build --force-recreate`. Without the last part, Podman keeps the old version running.
- **After a reboot**: Docker starts the app again by itself. For Podman, run `systemctl --user enable podman-restart.service` and `loginctl enable-linger` once.
- **If it doesn't open**: `podman compose logs app` says what it is doing.

The app only answers on this computer, and has no password. Your data is in Podman's or Docker's own storage and survives a restart or an update. `podman compose down -v` deletes it.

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
