# On your phone

With `LISTEN=0.0.0.0` and a password in `.env`, a phone on the home network can open the app. The tab "On your phone" in Settings explains that, says that plain `http` can be read, and explains Tailscale for `https` and for being away from home. Without a password, the app doesn't open to the network: every address shows how to set one.

## Sub-features

- `phone-explained` gives the lines for `.env`, the command, how to find the computer's address, and Tailscale.
- `phone-narrow` can be read at a phone's width without scrolling sideways.
- `phone-no-password` shows how to set a password in place of the app.
- `phone-network` opens the app at the computer's address on the network.

## How to get to it (user POV)

- Choose `Settings` at the bottom of the left column, then the tab `On your phone`.
- Put `LISTEN=0.0.0.0` in `.env`, start the app again and open the computer's address from another device.

## Driving it with verify.mjs

- **Explained.** Run `$V open /settings`, `$V click tab "On your phone"`, `$V wait "The computer's name becomes public."`, `$V proof phone-explained` and `$V eval 'document.querySelector("main").innerText.split("\n").join(" ")'`. Prints `LISTEN=0.0.0.0`, `compose up -d --force-recreate`, `hostname -I`, `http://192.168.1.20:`, `firewall`, `This isn't encrypted.` and `tailscale serve --bg`. The picture shows the tab from its top, with the steps for home first.
- **At a phone's width.** Run `$V resize 390 844`, `$V open /settings`, `$V click tab "On your phone"`, `$V wait "At home"`, `$V proof phone-narrow` and `$V eval '[...document.querySelectorAll("main, main *")].filter((one) => one.clientWidth > 0 && one.scrollWidth > one.clientWidth + 1).length'`. Prints `0`. The picture shows all the tabs and text that ends inside the window. Run `$V resize 1400 900`, `$V open /` and `$V wait "New project"`. The left column is back.
- **Without a password.** Run `$V listen 0.0.0.0`, `$V wait "The app is open to your network without a password" 30` and `$V proof phone-no-password`. The picture shows the line for `.env`, the command, and how to go back to this computer only. Run `curl -s -H "Host: tutor.example" "$($V eval location.origin | tr -d '"')/projects"`. Prints `The app is open to your network without a password`.
- **From the network.** Run `$V password "only for this"`, `$V eval "location.assign('http://$(hostname -I | cut -d' ' -f1):' + location.port + '/new')"`, `$V wait "Password"`, `$V fill "Password" "only for this"`, `$V click button "Open"`, `$V wait "What do you want to learn?"`, `$V proof phone-network` and `$V eval isSecureContext`. Prints `false`. The picture shows the app.
- **Closed again.** Run `$V listen`, `$V password`, `$V open /` and `$V wait "New project"`. The app opens at once.

## Gotchas

- Between `$V password` and `$V listen`, other devices on the network can reach the instance, with its password.
- Nothing here installs or runs Tailscale. `server/password.test.ts` tests what the app does behind an `https` proxy.
- `tests/browser/network.test.ts` adds a PDF and opens the book and a Citation over plain `http`, in Firefox and Chrome.
