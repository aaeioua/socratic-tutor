# Photos

The Learner adds up to three photos of their handwritten work to a message. The app makes them smaller and reads them into the message box, where the Learner corrects the text line by line and sends it. The photos stay with the message in the Thread. If a gap matters, the tutor asks what it says, and the question stays open. If the Learner notices only after the reply that a photo was misread, they say so on the line about the result, which then no longer counts.

## Sub-features

- `photo-added` shows a photo in the message box, where it can be taken out again.
- `photo-read` shows what was read beside the photo, with each gap highlighted.
- `photo-edited` corrects a line, and leaves what was typed as it was.
- `photo-sent` shows the photo with the message, also after a restart.
- `photo-larger` shows a photo over the whole window.
- `photo-refused` says why a file can't be added, that nothing could be read, or why the request failed.
- `photo-phone` has the photo above its text, and offers the camera.
- `photo-gap` has the tutor ask about a gap, with no result until the Learner says what it is.
- `photo-misread` withdraws the result of an answer that had a photo, and says why in the Concept's details.

## How to get to it (user POV)

- Press the button with a picture on it, left of the message box. On a phone, choose "Take a photo" or "Choose photos".
- Press "Read the photo", press a line to correct it, and press "Send".
- Press "Photo was misread" on the line about a result, above the reply that judged the answer.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Photos"`.

- **Added.** Run `$V fill "Your message" "Is this right?"`, `$V choose "$($V photo Work)"`, `$V wait "You check the text before you send it."`, `$V proof photo-added` and `$V look`. Prints `button "Enlarge photo 1"`, `button "Take out photo 1"` and `button "Read the photo"`. The picture shows the photo above the message box, which still has the question.
- **Read.** Run `$V click button "Read the photo"`, `$V wait "Check what was read."`, `$V proof photo-read` and `$V look`. Prints `button "Edit line 1: From $x^2 = 9$"` and `button "Edit line 2: so $x = [?]$"`. The picture shows two typeset lines beside the photo, with the gap highlighted.
- **Corrected.** Run `$V click button 'Edit line 2: so $x = [?]$'`, `$V fill "Line 2" 'so $x = 3$'`, `$V proof photo-edited`, `$V press Enter` and `$V look`. Prints `button "Edit line 2: so $x = 3$"`. The picture shows the second line in a text box, and the first still typeset.
- **Sent.** Run `$V click button "Send"`, `$V reply "Go on."`, `$V finished`, `$V proof photo-sent` and `$V look`. Prints `Is this right?` and `button "Add photos"`. The picture shows the photo above the text in the message, and an empty message box.
- **After a restart.** Run `$V compose restart app`, `$V wait "Go on." 60`, `$V open /`, `$V click link "Photos"`, `$V click link "Is this right?"`, `$V reply "Go on."`, `$V click button "Enlarge photo 1"`, `$V click button "Show the photo larger"`, `$V proof photo-larger` and `$V look`. Prints `button "Fit the photo to the window"`. The picture shows a part of the photo, larger than the window.
- **Saved.** Run `$V click button "Close"`, `$V rows messages`. Prints `"photos":`.
- **Nothing is left over.** Run `$V rows unsentPhotos`. Prints no `"file":`.
- **Refused.** Run `$V choose "$($V pdf Notes)"` and `$V wait "“Notes.pdf” isn't a photo."`. The page says so.
- **The request fails.** Run `$V choose "$($V photo Square square)"`, `$V click button "Read the photo"`, `$V wait "Claude is busy or out of order."`, `$V proof photo-refused` and `$V look`. Prints `button "Take out photo 1"` and `button "Try again"`. The picture shows the photo, still there, with the reason under it.
- **Nothing can be read.** Run `$V click button "Take out photo 1"`, `$V choose "$($V photo Wide wide)"`, `$V click button "Read the photo"` and `$V wait "Nothing in this photo could be read. Take it out and add another one"`. The app asks for another.
- **On a phone.** Run `$V click button "Take out photo 1"`, `$V resize 390 844`, `$V choose "$($V photo Phone)"`, `$V click button "Read the photo"`, `$V wait "Check what was read."` and `$V proof photo-phone`. The picture shows the photo above its text, and nothing is cut off at the right.
- **Taken out.** Run `$V click button "Take out photo 1"`, `$V gone "Check what was read."`, `$V resize 1400 900` and `$V rows unsentPhotos`. Prints no `"file":`.
- **A gap that matters.** Run `$V compose exec -T app load-sample`, `$V open /`, `$V click link "Abstract Algebra (sample)"`, `$V wait "9 new Concepts are on your map."`, `$V send "Hi" "$($V turn other 'What is a coset?' 'What is the left coset $gH$?')"`, `$V finished`, `$V choose "$($V photo Answer)"`, `$V click button "Read the photo"`, `$V wait "Check what was read."`, `$V send "All the hg." "$($V turn unreadable 'What did you write after the equals sign?')"`, `$V finished`, `$V gone "Missed: forming left"`, `$V proof photo-gap` and `$V look`. Prints `button "Just tell me"`. The picture shows the photo with its text, the tutor asking what is written there, and no line about a result between them.
- **A result from a photo.** Run `$V send "It says 3." "$($V turn wrong 'Not so. How many are there?' 'How many cosets has $H$?')"`, `$V finished`, `$V wait "Missed: forming left"`, `$V proof photo-result` and `$V look`. Prints `button "Photo was misread"`. The picture shows "Photo was misread" beside or under the line that says "Missed", above the last reply, although the photo came with the message before.
- **Misread.** Run `$V click button "Photo was misread"`, `$V wait "Withdrawn: forming left"`, `$V gone "Photo was misread"`, `$V click text "Withdrawn:"`, `$V wait "Not asked again yet"`, `$V click text "Not asked again yet"`, `$V wait "Withdrawn, because you said that the photo was misread."` and `$V proof photo-misread`. The picture shows the answer and the reply still in the Thread, with "Withdrawn" between them, and the reason in the Concept's details.
- **Withdrawn in the log.** Run `$V rows log`. Prints `"by": "misread"`.

## Gotchas

- The choice between the camera and the photos shows only on a touch screen, which the browser here doesn't have. `tests/browser/photos.test.ts` has one.
- The scripted model reads the same two lines in every upright photo, whatever is in it.
- A photo that was read but never sent goes after a day.
