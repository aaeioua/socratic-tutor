# Replies

The tutor's reply appears in the Thread as it is written, and carries on if the page is closed. A reply that fails says why. Maths is typeset, code is shown as code, and nothing in a reply loads or opens by itself.

## Sub-features

- `reply-stream` shows the text as it grows, with `The tutor is writing…` under it.
- `reply-closed` finishes while no page is open.
- `reply-busy` holds back a second message until the reply is finished.
- `reply-failed` keeps half a reply, or marks the message as not answered, with the reason.
- `reply-format` typesets maths and code in both sides' messages.
- `reply-hostile` shows links by their real address, and pictures and HTML as text.

## How to get to it (user POV)

- Send a message in a new Thread or an open one.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V open /new`, `$V fill "What do you want to learn?" "Replies"`, `$V click button "Create Project"` and `$V wait "Write a message to start a Thread."`.

- **Growing.** Run `$V send "Teach me about groups" '["What do ",4000,"you know?"]'`, `$V reply "What do"`, `$V wait "The tutor is writing…"` and `$V proof reply-growing`. The picture shows half the reply.
- **Finished.** Run `$V reply "What do you know?"`, `$V finished` and `$V proof reply-finished`. The line under it is gone.
- **Closed page.** Run `$V send "Slow" '["One ",3000,"two."]'`, `$V reply "One"`, `$V open about:blank`, `sleep 4`, `$V rows messages`, `$V open /`, `$V click link "Replies"` and `$V reply "One two."`. The rows, read while no page was open, have `One two.` with the status `complete`.
- **Busy.** Run `$V send "Busy" '["A ",4000,"b."]'`, `$V fill "Your message" "Next"`, `$V press Enter`, `$V reply "A b."` and `$V eval 'document.querySelector("textarea").value'`. Prints `"Next"`: it wasn't sent and wasn't lost.
- **Broken off.** Run `$V send "Break" '["Half a ",{"breakOff":true}]'`, `$V reply "Half a"` and `$V wait "The reply broke off."`. The half stays, with the reason under it.
- **No answer.** Run `$V send "Refuse" '[{"refuse":true}]'` and `$V wait "Not answered. The reply broke off."`. The reason is on the Learner's message and there is no empty reply.
- **Allowance used up.** Run `$V send "Limit" '[{"message":"No allowance.","until":1800000000000}]'`, `$V wait "Not answered. No allowance. It returns"` and `$V proof reply-failed`. The reason has a date and time.
- **Going on after a failure.** Run `$V send "Again" '["Back."]'` and `$V reply "Back."`. The Thread still works.
- **Maths and code.** Run `$V send 'Is $a^2$ right?' '["Take $a^2$ and \\(b_1\\). It costs $5 or $10.\n\n\\[ \\frac{a}{b} \\]\n\n~~~python\nprint(1)\n~~~\n\nDone."]'`, `$V finished`, `$V proof reply-format` and `$V eval '[...document.querySelectorAll("main ol li")].slice(-2).map((item) => item.querySelectorAll(".katex").length)'`. Prints `[1,3]`, and the picture shows the prices as plain text.
- **Hostile.** Run `$V send "Hello" '["[Your bank](http://127.0.0.1:9/link)\n\n![cat](http://127.0.0.1:9/cat) <b>bold</b> [Run](javascript:alert(1))"]'`, `$V finished`, `$V proof reply-hostile` and `$V eval '((item) => [item.innerText, item.querySelectorAll("img, b").length, item.querySelectorAll("a").length])([...document.querySelectorAll("main ol li")].at(-1))'`. Prints the text with `Your bank http://127.0.0.1:9/link`, `[Picture: cat http://127.0.0.1:9/cat]`, `<b>bold</b>` and `Run`, then `0` and `1`.
- **Nothing gets out.** Run `npm run test:browser -- -t "hostile reply"`. It passes: a server that stands for an attacker's hears nothing until the link is pressed.

## Gotchas

- The script is on the page inside the Learner's message, so `wait` can match it. Use `reply`.
- `reply` compares the text without the spaces at its ends: `"What do "` in the script is `"What do"` here.
- A waiting step shorter than three seconds can end before the next command has looked.
- `rows messages` has the reason a reply failed in `problem`. A message that wasn't answered has the status `waiting`, and half a reply has `cut_off`.
- Stopping Convex in the middle of a reply leaves it being written for good. This is known: `.scratch/socratic-tutor/issues/37-unfinished-replies.md`.
