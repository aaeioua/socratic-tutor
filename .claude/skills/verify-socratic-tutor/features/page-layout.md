# Page layout

A wide window shows three columns: the Project's Threads and Sources, the Thread, and a panel for the book and Concepts. The panel can be closed. In a narrow window the left column becomes a menu and the panel starts closed.

## Sub-features

- `layout-panel` closes and opens the right panel.
- `layout-tabs` switches the panel between Book and Concepts.
- `layout-menu` opens the left column as a menu in a narrow window.
- `layout-narrow-panel` covers the Thread with the panel in a narrow window.

## How to get to it (user POV)

- Open any Project, in a wide window or a narrow one.

## Driving it with verify.mjs

Preconditions:

- A new Project is open. Run `$V project "Layout"`.

- **Tabs.** Run `$V proof layout-wide`, `$V click tab "Concepts"` and `$V wait "This Project has no Concepts yet."`. The panel changes.
- **Close and open.** Run `$V click button "Close the panel"`, `$V gone "This Project has no Concepts yet."`, `$V click button "Open the book and Concepts"` and `$V click button "Next page"`. The panel is back, on Book.
- **Narrow.** Run `$V resize 390 844`, `$V open /`, `$V click link "Layout"`, `$V wait "Write a message to start a Thread."`, `$V gone "Add a Source"` and `$V proof layout-narrow`. Only the Thread shows.
- **Menu.** Run `$V click button "Open the menu"`, `$V wait "Add a Source"`, `$V proof layout-menu`, `$V click link "New Thread"` and `$V gone "Add a Source"`. Following a link closes the menu.
- **Panel over the Thread.** Run `$V click button "Open the book and Concepts"`, `$V click tab "Concepts"`, `$V wait "This Project has no Concepts yet."`, `$V proof layout-narrow-panel`, `$V click button "Close the panel"` and `$V gone "This Project has no Concepts yet."`. The Thread shows again.
- **Wide again.** Run `$V resize 1400 900` and `$V wait "Add a Source"`. The left column is back.

## Gotchas

- Whether the panel starts open is decided when the Project is opened, so resizing an open Project doesn't close it.
- Concepts only says that there is nothing to see yet. [Book](book.md) has a file of its own.
- A Source's page has no right panel.
