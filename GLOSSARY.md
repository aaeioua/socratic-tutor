# Socratic Tutor

A self-hosted AI tutor that teaches one person from their own material by asking before telling.

## Language

**Learner**:
The one person an install teaches. This is a role in the app, so the person building it is "the developer", even when they try it themselves.
_Avoid_: User, student, account

**Project**:
One learning endeavour, holding its own Threads, Sources, Instructions and Learner Model.
_Avoid_: Course, workspace, notebook, subject

**Goal**:
What the Learner wants to learn in a Project, in their own words. A Project can begin with one instead of a Source, and then its Concept Map is drafted for it.
_Avoid_: Topic, objective, prompt

**Thread**:
One conversation between the Learner and the tutor within a Project.
_Avoid_: Chat, session, conversation

**Source**:
Material the Learner adds to a Project for the tutor to teach from, such as a textbook, paper or set of notes. It is a PDF, an EPUB, a text or a web page. A text is a Markdown or plain text file. Its places are known by their headings and not by pages, and so are those of an EPUB, and of a web page, of which the app keeps a copy.
_Avoid_: Context, document, knowledge, file

**Chapter**:
The unit of a Source that the Learner starts at one time. A Source without chapters of its own, such as a paper, is one Chapter unless it is long enough to be split.
_Avoid_: Section, unit, lesson, module

**Citation**:
A mark in the tutor's reply that points to the exact place in a Source a statement comes from. It shows where to look, and is not proof that the statement is right.
_Avoid_: Reference, footnote, link, source

**Instructions**:
The Learner's standing directions on how to tutor, given for every Project or for one. A request made in a Thread holds only there and is not part of them.
_Avoid_: System prompt, rules, custom prompt, preferences

**Concept**:
A single idea or skill that the Learner can be shown to understand or not.
_Avoid_: Topic, node, skill, knowledge component

**Part**:
One of the few things that make up a Concept and can be asked about separately.
_Avoid_: Facet, aspect, step, sub-concept

**Mastered**:
Said of a Concept when the Learner has shown they understand every Part of it, or has said so themselves. It does not fade with time; being due is separate.
_Avoid_: Known, learned, complete, covered

**Review**:
A short round of fresh questions checking that Concepts mastered earlier still hold.
_Avoid_: Revision, quiz, flashcards, test

**Due**:
Said of a Part when enough time has passed since the Learner last passed it that it should be asked about again. A Concept is due when any of its Parts is.
_Avoid_: Overdue, expired, stale, forgotten

**Prerequisite**:
A Concept that must be understood before another one makes sense. A Concept that only helps, for example by appearing in one step of a proof, is not a Prerequisite.
_Avoid_: Dependency, related Concept

**Offer**:
The line under a reply that asks whether to add what the Learner asked about to their Concept Map, or to start the Chapter that covers it. The app makes it, and nothing happens without a yes.
_Avoid_: Suggestion, proposal, recommendation

**Concept Map**:
A Project's Concepts and the Prerequisite links between them.
_Avoid_: Curriculum, curriculum graph, knowledge graph, syllabus

**Learner Model**:
The persistent, inspectable record of which Concepts the Learner has mastered and the evidence for it.
_Avoid_: Memory, profile, progress

**Backup**:
A complete copy of everything in an install except keys and sign-ins, made so that it can be restored.
_Avoid_: Snapshot, export, archive

**Export**:
A copy of one Project's Threads, Learner Model and Concept Map for reading outside the app. It can't be loaded back in.
_Avoid_: Backup, download, dump
