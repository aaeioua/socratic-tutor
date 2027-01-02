# Open the app

The Learner opens the app's address and is signed in, here without a password. [Password](password.md) has the other case. While the app starts, a page says so and gives way to the app by itself. Without a password, only this computer's own browser, at `localhost` or `127.0.0.1`, gets an answer. [On your phone](on-your-phone.md) has the network.

## Sub-features

- `open-first` shows the New Project page when there are no Projects and a model can answer. Without one, the [first run](first-run.md) shows.
- `open-starting` shows a waiting page until Convex and the app are ready.
- `open-restart` keeps every Project and Thread.
- `open-refused` turns away other host names and other sites' pages.

## How to get to it (user POV)

- Open `http://localhost:<port>` in a browser.
- Open `http://127.0.0.1:<port>`.

## Driving it with verify.mjs

Preconditions:

- The database is empty, for the first step only.

- **First page.** Run `$V open /`, `$V wait "What do you want to learn?"` and `$V wait "Choose a file"`. The page has the button `Choose a file`.
- **Something to keep.** Run `$V project "Kept"`, `$V send "Before" '["Safe."]'` and `$V reply "Safe."`. The reply shows.
- **Starting page.** Restart both containers and hold Convex still, so that the app has to wait. Run `$V compose stop`, `$V compose start`, `$V compose pause convex`, `$V open /`, `$V wait "Starting"`, `$V wait "This usually takes a few seconds."` and `$V proof starting`. The heading is `Starting`.
- **Opens by itself.** Let Convex go on and touch nothing else. Run `$V compose unpause convex` and `$V wait "New project"`. The list of Projects takes the page's place.
- **Kept.** Run `$V click link "Kept"`, `$V reply "Safe."` and `$V proof kept`. The Thread is as it was.
- **Other address.** Run `$V eval 'location.assign(location.href.replace("localhost", "127.0.0.1"))'`, `$V reply "Safe."` and `$V eval location.host`. Prints `127.0.0.1` and the port.
- **Refused.** Another host name, then another site's page. Run `curl -s -H "Host: evil.example" "$($V eval location.origin | tr -d '"')"`. Prints `This app only answers to localhost and 127.0.0.1.`. Run `curl -s -H "Origin: http://evil.example" "$($V eval location.origin | tr -d '"')"`. Prints `This app only answers to localhost and 127.0.0.1.`.
- **Back.** Run `$V open /` and `$V eval location.hostname`. Prints `"localhost"`.

## Gotchas

- `$V compose restart` with no name can leave the app stopped under Podman, which starts it only while Convex runs. Podman prints the error and exits 0.
- While the app is starting, `$V doctor` fails several checks. Wait for the page first.
- The other pages that show in place of the app are in [When the app can't open](cannot-open.md).
- The page `The app couldn't start` shows after three failed tries at loading the functions, or five minutes without Convex. No step here reaches it.
- `Connecting…` for more than a few seconds means the live connection is refused. Look at `$V compose logs app`.
