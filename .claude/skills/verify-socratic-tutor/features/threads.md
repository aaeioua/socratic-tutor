# Threads

A Thread is one conversation in a Project. The Learner's first message starts it and becomes its title, except in a [Review](review.md). The left column lists the Project's Threads with the last used first and its Reviews folded into one row under them, and opening a Project shows the first that isn't a Review. The menu beside a title renames or deletes the Thread. A new name can be undone. Before a Thread is deleted, a confirmation says what goes and what stays, and offers to export the replies that were reported in it.

## Sub-features

- `thread-start` starts a Thread with the first message.
- `thread-list` puts the Thread the Learner last wrote in first.
- `thread-reopen` opens the last Thread that isn't a Review when the Project is opened.
- `thread-earlier` shows a long Thread from its end, with older messages on request.
- `thread-compose` handles Enter, Shift and Enter, and messages that are too long.
- `thread-missing` explains an address with no Thread.
- `thread-rename` saves a new name, and takes it back with Undo.
- `thread-delete` says what goes and what stays, and deletes the Thread if confirmed.

## How to get to it (user POV)

- Open a Project with no Threads and write a message.
- Choose `New thread` in the left column and write a message.
- Choose a Thread's title in the left column.
- Open a Project, which opens its last Thread that isn't a Review.
- Press the three dots beside a Thread's title, and choose `Rename` or `Delete…`.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Analysis"`.

- **First Thread, with Enter.** Run `$V fill "Your message" "Limits"`, `$V press Enter`, `$V reply "Go on."` and `$V look`. Prints `link "Limits"`, in the left column.
- **Second Thread, with the button.** Run `$V click link "New thread"`, `$V wait "Write a message to start a thread."`, `$V send "Series" '["About series."]'` and `$V reply "About series."`. The new Thread is open.
- **Reopen by title.** Run `$V click link "Limits"` and `$V reply "Go on."`. The first Thread shows.
- **Order.** Write in the older Thread. Run `$V send "More" '["More limits."]'`, `$V reply "More limits."` and `$V eval '[...document.querySelectorAll("nav section:first-of-type a")].map((link) => link.innerText)'`. Prints `Limits`, `Series`, `New thread`.
- **Reopen by Project.** Run `$V open /`, `$V click link "Analysis"`, `$V reply "More limits."` and `$V proof thread-reopened`. The Thread last written in shows.
- **New line.** Run `$V fill "Your message" "One line"`, `$V press Shift+Enter` and `$V eval 'document.querySelector("textarea").value'`. Prints `"One line\n"`, and nothing was sent.
- **Too long.** Run `$V fill "Your message" "$(printf 'a%.0s' {1..20001})"`, `$V click button "Send"`, `$V wait "Use 20,000 characters or fewer."` and `$V eval 'document.querySelector("textarea").value.length'`. Prints `20001`: the box keeps the message.
- **Long Thread.** Fill a Thread with 22 messages. Run `for i in $(seq 1 9); do $V send "Message $i" "[\"Answer $i.\"]" && $V finished || exit 1; done`, `$V open /`, `$V click link "Analysis"`, `$V reply "Answer 9."` and `$V eval 'document.querySelectorAll("main ol li").length'`. Prints `20`.
- **Earlier messages.** Run `$V click button "Show earlier messages"`, `$V gone "Show earlier messages"` and `$V eval 'document.querySelector("main ol li").innerText'`. Prints `"Limits"`, the first message.
- **Missing Thread.** Run `$V eval 'location.assign(location.pathname.replace(/[^/]+$/, "nope"))'`, `$V wait "There is no thread at this address."` and `$V look`. Prints `link "Limits"`, still in the left column.
- **Proof of what is saved.** Run `$V rows threads`. Prints `"title": "Series"` and `"title": "Limits"`.
- **The menu.** Run `$V click button "Rename or delete Series"`, `$V proof thread-menu` and `$V look`. Prints `Rename` and `Delete…`. The picture shows the menu under the three dots beside Series.
- **Rename.** Run `$V click menuitem "Rename"`, `$V fill "Name of the thread" "Infinite series"`, `$V press Enter`, `$V wait "Saved. It was “Series”."`, `$V proof thread-renamed` and `$V look`. Prints `link "Infinite series"` and `button "Undo"`. The picture shows the new name in the left column, with Undo under it.
- **Undo.** Run `$V click button "Undo"`, `$V gone "Saved. It was"` and `$V look`. Prints `link "Series"`. Prints no `Infinite series`.
- **An empty name.** Run `$V click button "Rename or delete Series"`, `$V click menuitem "Rename"`, `$V fill "Name of the thread" " "`, `$V press Enter`, `$V wait "A thread needs a name."`, `$V proof thread-name-refused`, `$V click textbox "Name of the thread"`, `$V press Escape`, `$V gone "A thread needs a name."` and `$V look`. Prints `link "Series"`. The picture shows the reason under the box.
- **Cancel.** Run `$V click link "Limits"`, `$V reply "Answer 9."`, `$V click text "Something's wrong with this reply"`, `$V click button "Not helpful"`, `$V wait "You reported: not helpful."`, `$V click button "Rename or delete Limits"`, `$V click menuitem "Delete…"`, `$V wait "You reported 1 reply in it."`, `$V wait "Copies stay in older backups for about a month."`, `$V proof thread-confirm`, `$V click button "Cancel"`, `$V gone "Your results stay"` and `$V look`. Prints `link "Limits"`. The picture shows what goes, what stays and an offer to export the reply, with Cancel and a red Delete Thread.
- **Delete the open one, while a reply is being written.** Run `$V send "And now?" '["Now ", 60000, "then."]'`, `$V reply "Now"`, `$V click button "Rename or delete Limits"`, `$V click menuitem "Delete…"`, `$V wait "You reported 1 reply in it."`, `$V click button "Delete thread"`, `$V reply "About series."`, `$V proof thread-deleted` and `$V look`. Prints `link "Series"`. Prints no `link "Limits"`. The picture shows the other Thread, and only that one in the left column.
- **Nothing is left of it.** Run `$V rows messages`. Prints `About series.`. Prints no `Answer 9.`. Run `$V rows flaggedReplies`. Prints no `not_helpful`.
- **In a narrow window.** The right panel covers the Thread there. Run `$V resize 390 800`, `$V click button "Close the panel"`, `$V click button "Open the menu"`, `$V click button "Rename or delete Series"`, `$V click menuitem "Delete…"`, `$V wait "Your results stay"`, `$V proof thread-narrow`, `$V click button "Delete thread"`, `$V wait "Write a message to start a thread."` and `$V resize 1400 900`. The picture shows the confirmation over the menu.

## Gotchas

- A title is the message's first line, cut at a word near 60 characters. With a script, that is still only the text before it.
- `Send` is disabled while the box is empty or a reply is being written, so a `click` on it then runs out of time.
- `Show earlier messages` appears only above 20 messages, and a Thread gets two for each one the Learner sends.
- Export saves a file through the browser, which `run` doesn't check.
- This Project has no Concepts. That a deleted Thread's results stay is tested by `npm run test:browser` and `convex/deletion.test.ts`.
