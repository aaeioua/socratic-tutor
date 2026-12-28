# Sources

The Learner adds a PDF, an EPUB, or a Markdown or text file, by dropping it or choosing it, or a web page by its address. The app reads its text in the background, one Source at a time. The Source's page and the left column show how far it has got, or why the file can't be read. A scan is read by OCR, in English at first, and the Learner can choose other languages for it.

## Sub-features

- `source-add` adds a PDF to an open Project.
- `source-progress` counts the pages while they are read.
- `source-queue` keeps the other Sources waiting for their turn.
- `source-large` takes a 67 MB file.
- `source-refused` says why a file can't be read, and lets the Learner try again or use another file.
- `source-scan` reads a scan without text by OCR, and again in another language.
- `source-text` adds a Markdown or text file, whose headings make its Chapters.
- `source-epub` adds an EPUB, whose own list of contents gives its Chapters, or says why it can't.
- `source-web` saves the article of a web page, or says why it can't.
- `source-restart` carries on after Convex is stopped partway.
- `source-missing` explains an address with no Source.

## How to get to it (user POV)

- Choose `Add a Source` in the left column of a Project.
- Start a Project from a PDF, an EPUB, a text or a web page. See [Projects](projects.md).
- Choose a Source in the left column to see its page. Its link is named with its state, as in `Better 3 pp.`

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Sources"`.

- **Progress and queue.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Long text 2000)"`, `$V wait " of 2000 pages"`, `$V proof source-reading`, `$V click link "Add a Source"`, `$V choose "$($V pdf Next)"`, `$V wait "Waiting for another Source to be read first."`, `$V proof source-waiting` and `$V wait "3 pages, 1 Chapter" 90`. The second Source waits for the first.
- **Large file, dropped.** Run `$V click link "Add a Source"`, `$V drop "$($V pdf Large large)"`, `$V wait "3 pages, 1 Chapter"` and `$V wait "Large"`. The file arrived whole.
- **Scan.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Scan scan)"` and `$V wait "3 pages, 1 Chapter"`. A scan with hidden text is accepted.
- **Scan without text.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Pictures pictures 60)"`, `$V wait "This is a scan"`, `$V wait " of 60 pages"`, `$V proof source-scan` and `$V wait "60 pages, 2 Chapters. A scan, read in English" 90`. The picture shows that it is a scan, the language, the pages done, that a whole book takes minutes, and `Read`.
- **Another language.** This downloads German from GitHub. Run `$V click link "Add a Source"`, `$V choose "$($V pdf Deutsch german)"`, `$V wait "3 pages, 1 Chapter. A scan, read in English" 60`, `$V click button "Read it in another language…"`, `$V click button "Remove English"`, `$V pick "Add a language" German`, `$V proof source-language`, `$V click button "Read it again"` and `$V wait "3 pages, 1 Chapter. A scan, read in German" 60`. The picture has only German among the chosen languages.
- **Started.** Run `$V click button "Start Deutsch"`, `$V wait "are on your map"`, `$V back`, `$V wait "A scan, read in German"` and `$V gone "Language of the scan"`. A started Chapter keeps its text.
- **Very dense page.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Dense dense)"` and `$V wait "1 page, 1 Chapter"`. A page with 9,000 pieces of text is saved.
- **Another kind of file.** Run `$V click link "Add a Source"`, `$V drop "$($V pdf Notes other)"` and `$V wait "This isn't a PDF"`. The page says so.
- **Markdown.** Run `$V click link "Add a Source"`, `$V choose "$($V notes Written)"`, `$V wait "Markdown, 2 Chapters"`, `$V proof source-text` and `$V look`. Prints `Groups` and `Rings`. Prints no `Show the pages`. The picture shows a page for the Source that says nothing about pages.
- **Plain text.** Run `$V click link "Add a Source"`, `$V choose "$($V notes Plain plain)"` and `$V wait "Text, 1 Chapter"`. Without headings it is one Chapter.
- **Not text.** Run `$V click link "Add a Source"`, `$V choose "$($V notes Bad not-text)"`, `$V wait "This file isn't text"`, `$V choose "$($V notes Bad empty)"` and `$V wait "no text"`. The page gives each reason before anything is sent.
- **An EPUB.** Run `$V click link "Add a Source"`, `$V choose "$($V epub Modern)"`, `$V wait "EPUB, 2 Chapters"`, `$V proof source-epub` and `$V look`. Prints `Modern`, `Groups` and `Rings`. The picture shows a page for the Source that says nothing about pages.
- **An EPUB that can't be read.** Run `$V click link "Add a Source"`, `$V choose "$($V epub Locked protected)"`, `$V wait "This book is copy-protected"`, `$V choose "$($V epub Broken damaged)"` and `$V wait "This file is damaged."`. The page gives each reason.
- **A web page.** This fetches one from Wikipedia. Run `$V fill "Or paste the address of a web page" "https://en.wikipedia.org/wiki/Quotient_group"`, `$V click button "Add the page"`, `$V wait "Web page, 1 Chapter" 60`, `$V proof source-web` and `$V look`. Prints `Quotient group` and `web page`. The picture shows a page for the Source that says nothing about pages of a book.
- **Not a page to add.** Run `$V click link "Add a Source"`, `$V fill "Or paste the address of a web page" "localhost:3000"`, `$V click button "Add the page"`, `$V wait "home network"`, `$V fill "Or paste the address of a web page" "https://en.wikipedia.org/wiki/No_such_page_at_all"`, `$V click button "Add the page"` and `$V wait "There is no page at this address." 30`. The page gives each reason.
- **Two files.** Run `$V drop "$($V pdf One)" "$($V pdf Two)"` and `$V wait "Add one file at a time."`. The page says so.
- **Refused.** Run `while IFS=: read kind reason; do $V click link "Add a Source" && $V choose "$($V pdf Bad $kind)" && $V wait "$reason" || exit 1; done <<< $'password:needs a password\nprotected:is copy-protected\ndamaged:is damaged\nno-text:hardly any text'` and `$V wait "can't be read"`. Each gives its own reason, and the left column marks it.
- **Try again.** Run `$V proof source-refused`, `$V click button "Try again"` and `$V wait "hardly any text"`. The same file gives the same reason.
- **Use another file.** Run `$V choose "$($V pdf Better)"`, `$V wait "3 pages, 1 Chapter"` and `$V wait "Better"`. The same Source is now named `Better`.
- **Stopped partway.** Run `$V click link "Add a Source"`, `$V choose "$($V pdf Cut text 2000)"`, `$V wait " of 2000 pages"`, `$V compose kill convex`, `$V compose start convex` and `$V wait "2000 pages, 50 Chapters" 90`. It carries on by itself.
- **Proof of what is saved.** The newest rows come first, and the made-up PDFs print 5 on their first page. Run `$V rows jobs`. Prints `"broken":`, `"status": "done"` and `"kind": "read_text"`: it was cut off, and finished. Run `$V rows pages`. Prints `"n": 2000`, `"printed": "2004"`, `"n": 1999` and `"printed": "2003"`.
- **Missing Source.** Run `$V eval 'location.assign(location.pathname.replace(/[^/]+$/, "nope"))'`, `$V wait "There is no Source at this address."` and `$V look`. Prints `Better`, still in the left column.

## Gotchas

- After Convex is stopped, it can need half a minute to start and read the book again.
- A small PDF is read before the next command has looked. Use one with thousands of pages to see the progress.
- `rows` prints only the last 100 rows, newest first.
- A real book shows what made-up text can't: `choose` takes any path. Hungerford, in `~/socratic-tutor-materials/textbooks/`, should be ready in about 10 seconds. Don't publish its screenshots.
- Downloading and removing one is in [Remove a Source](remove-a-source.md). Opening its book is in [Book](book.md), and what follows the reading in [Chapters](chapters.md).
