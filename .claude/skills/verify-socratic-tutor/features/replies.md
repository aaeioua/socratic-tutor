# Replies

The tutor's reply appears in the Thread as it is written, and carries on if the page is closed. The Learner can stop it. One cut off by a crash is written again by itself, and one that fails says why and waits for the Learner. Maths is typeset, code is shown as code, and nothing in a reply loads or opens by itself.

## Sub-features

- `reply-stream` shows the text as it grows, with `The tutor is writing…` under it.
- `reply-closed` finishes while no page is open.
- `reply-stop` puts Stop in place of Send, and keeps the text so far.
- `reply-crash` greys out a reply that a crash cut off, and replaces it about 8 seconds later.
- `reply-again` sends a message that got no reply again, edited or not, or has half a reply written again.
- `reply-busy` holds back a second message until the reply is finished.
- `reply-failed` keeps half a reply, or marks the message as not answered, with the reason.
- `reply-format` typesets maths and code in both sides' messages.
- `reply-hostile` shows links by their real address, and pictures and HTML as text.

## How to get to it (user POV)

- Send a message in a new Thread or an open one.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Replies"`.

- **Growing.** Run `$V send "Teach me about groups" '["What do ",4000,"you know?"]'`, `$V reply "What do"`, `$V wait "The tutor is writing…"` and `$V proof reply-growing`. The picture shows half the reply.
- **Finished.** Run `$V reply "What do you know?"`, `$V finished`, `$V gone "The tutor is writing…"` and `$V proof reply-finished`. The line under it is gone.
- **Closed page.** Read the rows while no page is open. Run `$V send "Slow" '["One ",3000,"two."]'`, `$V reply "One"`, `$V open about:blank`, `sleep 4` and `$V rows messages`. Prints `"shown": "One two."` and `"status": "complete"`. Run `$V open /`, `$V click link "Replies"` and `$V reply "One two."`. The whole reply shows.
- **Busy.** Run `$V send "Busy" '["A ",4000,"b."]'`, `$V fill "Your message" "Next"`, `$V press Enter`, `$V reply "A b."` and `$V eval 'document.querySelector("textarea").value'`. Prints `"Next"`: it wasn't sent and wasn't lost.
- **Stopped.** Run `$V send "Stop" '["Half a ",20000,"reply."]'`, `$V reply "Half a"`, `$V click button "Stop"`, `$V wait "Stopped."`, `$V proof reply-stopped` and `$V reply "Half a"`. The half stays. Run `$V look`. Prints `button "Send"`.
- **Stopped before the first word.** Run `$V send "Early" '[20000,"Late."]'`, `$V click button "Stop"`, `$V wait "Not answered."` and `$V look`. Prints `button "Send again"`.
- **App crash.** Run `$V send "Crash" '["Partial ",4000,"done."]'`, `$V reply "Partial"`, `$V compose kill app`, `$V compose start app`, `$V wait "The reply was cut off."`, `$V proof reply-app-crash` and `$V reply "Partial done."`. The new reply is whole. The picture shows the partial text greyed out.
- **Convex crash.** Run `$V send "Crash" '["Partial ",4000,"done."]'`, `$V reply "Partial"`, `$V compose kill convex`, `$V compose start convex`, `$V wait "The reply was cut off." 60`, `$V proof reply-convex-crash` and `$V reply "Partial done."`. The new reply is whole. The picture shows the partial text greyed out.
- **Broken off every time.** Run `$V send "Break" '["Half a ",{"breakOff":true}]'`, `$V wait "The reply broke off 3 times." 40`, `$V proof reply-broken-off` and `$V reply "Half a"`. The half stays. The picture shows it greyed out, with `Write it again` under the reason.
- **Written again.** Run `$V click button "Write it again"`, `$V wait "The reply was cut off."` and `$V wait "The reply broke off 3 times." 40`. It was tried again, and the same script broke off again.
- **No answer.** Run `$V send "Refuse" '[{"refuse":true}]'`, `$V wait "Not answered. The reply broke off 3 times." 40` and `$V eval '[...document.querySelectorAll("main ol li")].at(-1).ariaLabel'`. Prints `"You"`: there is no empty reply after the Learner's message.
- **Allowance used up.** Run `$V send "Limit" '[{"message":"No allowance.","until":1800000000000}]'`, `$V wait "Not answered. No allowance. It returns"` and `$V proof reply-failed`. The picture shows a date and time in the reason.
- **Edited and sent again.** Run `$V click link "New thread"`, `$V send "Typo" '[{"message":"Busy."}]'`, `$V click button "Edit"`, `$V fill "Edit your message" "Fixed"`, `$V click button "Send again"`, `$V reply "Go on."` and `$V eval 'document.querySelector("li[aria-label=You] .markdown").innerText'`. Prints `"Fixed"`.
- **Going on after a failure.** Run `$V send "Again" '["Back."]'` and `$V reply "Back."`. The Thread still works.
- **Maths and code.** Run `$V send 'Is $a^2$ right?' '["Take $a^2$ and \\(b_1\\). It costs $5 or $10.\n\n\\[ \\frac{a}{b} \\]\n\n~~~python\nprint(1)\n~~~\n\nDone."]'`, `$V finished`, `$V proof reply-format` and `$V eval '[...document.querySelectorAll("main ol li")].slice(-2).map((item) => item.querySelectorAll(".katex").length)'`. Prints `[1,3]`. The picture shows the prices as plain text.
- **Hostile.** Run `$V send "Hello" '["[Your bank](http://127.0.0.1:9/link)\n\n![cat](http://127.0.0.1:9/cat) <b>bold</b> [Run](javascript:alert(1))"]'`, `$V finished`, `$V proof reply-hostile` and `$V eval '((item) => [item.innerText, item.querySelectorAll("img, b").length, item.querySelectorAll("a").length])([...document.querySelectorAll("main ol li")].at(-1))'`. Prints the text with `Your bank http://127.0.0.1:9/link`, `[Picture: cat http://127.0.0.1:9/cat]`, `<b>bold</b>` and `Run`, then `0,1`: no picture or bold text, and one link.
- **Nothing gets out.** Run `npm run test:browser -- -t "hostile reply"`. It passes: a server that stands for an attacker's hears nothing until the link is pressed.

## Gotchas

- The script is on the page inside the Learner's message, so `wait` can match it. Use `reply`.
- `reply` compares the text without the spaces at its ends: `"What do "` in the script is `"What do"` here.
- A waiting step shorter than three seconds can end before the next command has looked.
- `rows messages` has the reason a reply failed in `problem`. A message that wasn't answered has the status `waiting`, half a reply has `cut_off`, and one the Learner stopped has `stopped`. `writing` is there until a reply has ended for good.
- A reply that breaks off is tried three times, 8 seconds apart, so its reason shows after about 16 seconds.
- `finished` also waits while a cut-off reply is about to start again.
