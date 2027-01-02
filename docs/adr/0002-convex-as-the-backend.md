# Convex is the backend

Convex holds all the data and runs the server code: database, file storage, text search, scheduled jobs and live updates. The developer chose it on 2026-12-24 because they plan a hosted version later, and the same backend code runs both self-hosted and in Convex's cloud. Most server code is written as Convex functions, so leaving Convex would mean rewriting it.

## Considered options

- **One Node process with one SQLite file**: simpler to install, back up and leave, and its text search matches word forms. It is the better choice if there is never a hosted version, which would need another database and its own live updates.
- **Postgres with a separate worker**: suits a hosted version, but we would build live updates and the job queue ourselves.

## Consequences

- A self-hosted install runs two containers, and a third if the Learner has Compose run Ollama beside the app. The browser talks only to the app, which passes the live connection on to Convex.
- The app must load its functions into Convex when it starts or is upgraded.
- Convex installs packages that can't be bundled, such as LiteParse, from npm the first time, so a first start needs the internet.
- An older Convex can't use data a newer one has opened, so going back to an older release sets the data aside, starts Convex empty and restores a backup. A number in `compose.yaml` says which Convex is older.
- Convex doesn't retry an action that a restart cuts short, so the app keeps its own job list.
- Convex's text search doesn't match word forms, so "subgroups" misses "subgroup".
- Programs such as Claude Code and Pandoc don't belong in Convex's container. Claude Code runs in the app's container.
- Convex is under the Functional Source License: free to use and pass on, except to compete with Convex. Each version becomes Apache-2.0 after two years.
