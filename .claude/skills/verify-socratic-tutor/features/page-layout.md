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

- A new Project is open. Run `$V open /new`, `$V fill "What do you want to learn?" "Layout"`, `$V click button "Create Project"` and `$V wait "This Project has no book yet."`.

- **Tabs.** Run `$V proof layout-wide`, `$V click tab "Concepts"` and `$V wait "This Project has no Concepts yet."`. The panel changes.
- **Close and open.** Run `$V click button "Close the panel"`, `$V gone "This Project has no Concepts yet."`, `$V click button "Open the book and Concepts"` and `$V wait "This Project has no book yet."`. The panel is back, on Book.
- **Narrow.** Run `$V resize 390 844`, `$V open /`, `$V click link "Layout"`, `$V wait "Write a message to start a Thread."`, `$V gone "No Sources yet"` and `$V proof layout-narrow`. Only the Thread shows.
- **Menu.** Run `$V click button "Open the menu"`, `$V wait "No Sources yet"`, `$V proof layout-menu`, `$V click link "New Thread"` and `$V gone "No Sources yet"`. Following a link closes the menu.
- **Panel over the Thread.** Run `$V click button "Open the book and Concepts"`, `$V wait "This Project has no book yet."`, `$V proof layout-narrow-panel`, `$V click button "Close the panel"` and `$V gone "This Project has no book yet."`. The Thread shows again.
- **Wide again.** Run `$V resize 1400 900` and `$V wait "No Sources yet"`. The left column is back.

## Gotchas

- Whether the panel starts open is decided when the Project is opened, so resizing an open Project doesn't close it.
- The left column, Book, Concepts and Sources only have their empty states yet.
