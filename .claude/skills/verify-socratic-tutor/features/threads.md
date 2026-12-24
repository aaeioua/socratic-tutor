# Threads

A Thread is one conversation in a Project. The Learner's first message starts it and becomes its title. The left column lists the Project's Threads with the last used first, and opening a Project shows that one.

## Sub-features

- `thread-start` starts a Thread with the first message.
- `thread-list` puts the Thread the Learner last wrote in first.
- `thread-reopen` opens the last Thread when the Project is opened.
- `thread-earlier` shows a long Thread from its end, with older messages on request.
- `thread-compose` handles Enter, Shift and Enter, and messages that are too long.
- `thread-missing` explains an address with no Thread.

## How to get to it (user POV)

- Open a Project with no Threads and write a message.
- Choose `New Thread` in the left column and write a message.
- Choose a Thread's title in the left column.
- Open a Project, which opens its last Thread.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V open /new`, `$V fill "What do you want to learn?" "Analysis"`, `$V click button "Create Project"` and `$V wait "Write a message to start a Thread."`.

- **First Thread, with Enter.** Run `$V fill "Your message" "Limits"`, `$V press Enter` and `$V reply "Go on."`. The left column lists `Limits`.
- **Second Thread, with the button.** Run `$V click link "New Thread"`, `$V wait "Write a message to start a Thread."`, `$V send "Series" '["About series."]'` and `$V reply "About series."`. The new Thread is open.
- **Reopen by title.** Run `$V click link "Limits"` and `$V reply "Go on."`. The first Thread shows.
- **Order.** Write in the older Thread. Run `$V send "More" '["More limits."]'`, `$V reply "More limits."` and `$V eval '[...document.querySelectorAll("nav section:first-of-type a")].map((link) => link.innerText)'`. Prints `Limits`, `Series`, `New Thread`.
- **Reopen by Project.** Run `$V open /`, `$V click link "Analysis"`, `$V reply "More limits."` and `$V proof thread-reopened`. The Thread last written in shows.
- **New line.** Run `$V fill "Your message" "One line"`, `$V press Shift+Enter` and `$V eval 'document.querySelector("textarea").value'`. Prints `"One line\n"`, and nothing was sent.
- **Too long.** Run `$V fill "Your message" "$(printf 'a%.0s' {1..20001})"`, `$V click button "Send"` and `$V wait "Use 20,000 characters or fewer."`. The box keeps the message.
- **Long Thread.** Fill a Thread with 22 messages. Run `for i in $(seq 1 9); do $V send "Message $i" "[\"Answer $i.\"]" && $V finished || break; done`, `$V open /`, `$V click link "Analysis"`, `$V reply "Answer 9."` and `$V eval 'document.querySelectorAll("main ol li").length'`. Prints `20`.
- **Earlier messages.** Run `$V click button "Show earlier messages"`, `$V gone "Show earlier messages"` and `$V eval 'document.querySelector("main ol li").innerText'`. Prints `"Limits"`, the first message.
- **Missing Thread.** Run `$V eval 'location.assign(location.pathname.replace(/[^/]+$/, "nope"))'` and `$V wait "There is no Thread at this address."`. The left column still lists the Threads.
- **Proof of what is saved.** Run `$V rows threads`. Prints a row for `Limits` and one for `Series`, with the same `project`.

## Gotchas

- A title is the message's first line, cut at a word near 60 characters. With a script, that is still only the text before it.
- `Send` is disabled while the box is empty or a reply is being written, so a `click` on it then runs out of time.
- `Show earlier messages` appears only above 20 messages, and a Thread gets two for each one the Learner sends.
