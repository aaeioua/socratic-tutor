# Page layout

A wide window shows three columns: the Project's Threads and Sources, the Thread, and a panel for the book and Concepts. The panel can be closed. In a narrow window the left column becomes a menu and the panel starts closed. At a phone's width one thing shows at a time: the panel covers the Thread, confirmations come up from the bottom, and Back closes what is open before it leaves the page.

## Sub-features

- `layout-panel` closes and opens the right panel.
- `layout-tabs` switches the panel between Book and Concepts.
- `layout-menu` opens the left column as a menu in a narrow window.
- `layout-narrow-panel` covers the Thread with the panel in a narrow window.
- `layout-back` closes what is open over the page with Back.
- `layout-confirmation` shows a confirmation at the bottom of a phone's window.

## How to get to it (user POV)

- Open any Project, in a wide window or a narrow one.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Layout"`.

- **Tabs.** Run `$V proof layout-wide`, `$V click tab "Concepts"` and `$V wait "Start"`. The panel changes.
- **Close and open.** Run `$V click button "Close the panel"`, `$V gone "Start"`, `$V click button "Open the book and concepts"` and `$V wait "Start"`. The panel is back, on Concepts.
- **Narrow.** Run `$V resize 390 844`, `$V open /`, `$V click link "Layout"`, `$V wait "Write a message to start a thread."`, `$V gone "Add a source"` and `$V proof layout-narrow`. Only the Thread shows.
- **Menu.** Run `$V click button "Open the menu"`, `$V wait "Add a source"`, `$V proof layout-menu`, `$V click link "New thread"` and `$V gone "Add a source"`. Following a link closes the menu.
- **Panel over the Thread.** Run `$V click button "Open the book and concepts"`, `$V click tab "Concepts"`, `$V wait "Start"`, `$V proof layout-narrow-panel`, `$V click button "Close the panel"` and `$V gone "Start"`. The Thread shows again.
- **Back.** Run `$V click button "Open the book and concepts"`, `$V wait "Start"`, `$V back`, `$V gone "Start"` and `$V look`. Prints `Write a message to start a thread.`. Run `$V click button "Open the menu"`, `$V wait "Add a source"`, `$V back` and `$V gone "Add a source"`. The menu is closed.
- **Confirmation.** Run `$V click button "Open the menu"`, `$V click link "Project settings"`, `$V click button "Delete project…"`, `$V wait "This deletes"` and `$V proof layout-confirmation`. The picture shows the confirmation across the bottom of the window, with its whole text above two buttons. Run `$V back`, `$V gone "This deletes"` and `$V look`. Prints `button "Delete project…"`. Run `$V back` and `$V wait "Write a message to start a thread."`. One more Back leaves the settings.
- **Wide again.** Run `$V resize 1400 900` and `$V wait "Add a source"`. The left column is back.

## Gotchas

- Whether the panel starts open is decided when the Project is opened, so resizing an open Project doesn't close it.
- [Book](book.md) and [Concepts](concepts.md) have files of their own.
- `Write a message to start a thread.` has "start" in small letters, so waiting for `Start` finds only the button in the panel.
- A Source's page has no right panel.
- `verify.mjs` has no touch screen, so the message box behaves as on a computer. `tests/browser/phone.test.ts` covers the hint, Enter and the keyboard.
