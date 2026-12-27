# Coding standards

What a reviewer checks and `npm run check` can't.

## Data

- **Refer to a record by its ID, never by its text.** Code that has to know which message, question, answer or result is meant keeps the ID when it is made. The same words can stand in two messages, and an edit or a rewording changes them. Where only text exists, such as an answer that the model quotes, it is matched once, where it comes in, and the ID is used from there. If several fit, none is chosen by guessing.
- **A change to the tables that existing records don't fit brings its conversion**, tried on a copy of real data.

## Tests

- **A good test says what the Learner did and checks what the Learner would see.** Which functions were called, how the state is stored and the text of a prompt are left out. If the code is rearranged and the app behaves the same, no test should change.
- **The seam is the app's public Convex functions**, with the scripted fake behind the model interface. Tests call the functions the page calls and read the queries the page reads, using `convex-test`.
- **Rules that need many cases** and have no database, model or clock to set up get direct tests as well, such as mastery and review dates.

## Every change

- **A change to the prompt** brings its cases and a new accepted run.
- **A new public function** checks the sign-in.
- **A new dependency** has a licence that allows an open-source release.
