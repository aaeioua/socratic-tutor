SYS="You turn textbook chapters into Concept Maps that a one-to-one tutor uses to decide what to teach and what to check. You answer with one JSON object and nothing else."
CONCEPT="""A Concept is a single idea or skill that a learner can be shown to understand or not.

Rules for Concepts:
- One well-chosen open question must be enough for a tutor to judge whether the learner has the Concept. If you would need two unrelated questions, it is two Concepts. If two candidates would always be passed or failed together, it is one.
- Fold a theorem's routine corollaries, and a definition's standard examples and notation, into the Concept they belong to.
- Leave out history, exercises, one-off examples, and anything the chapter only mentions.
- Name each Concept the way the book does, in at most 8 words.
- {size}
- List them in the order they should be taught."""
SIZES={'coarse':"Give between 5 and 10 Concepts for the whole chapter: only the ones a learner must come away with.",
'fine':"Use as many Concepts as the chapter needs under these rules, and no more. There is no target number."}
CFIELDS="""Each Concept: "id" (c1, c2, ...), "name", "shows" (one sentence starting "Can", saying what a good answer demonstrates), "question" (one open question that would test it), "section" (the book's section number), "pages" (the page numbers, from the <page n> tags, where it is explained), "quote" (5 to 12 consecutive words copied exactly from the page where it is introduced, plain prose with no formulas)."""
LINK="""A link "from A to B" means A is a prerequisite of B: a learner who does not understand A could not follow the explanation of B, or could not answer B's question.

Rules for links:
- Direct prerequisites only. If A is needed for B and B for C, don't also link A to C unless C uses A directly.
- Coming earlier in the book is not enough. Neither is being about the same topic, or being useful motivation or an analogy.
- Check the direction of every link: ask "can B be understood by someone who has never met A?" If yes, there is no link.
- A Concept may have no links.

Examples from a calculus book:
- "Limit of a function" to "Derivative at a point": link. The derivative is defined as a limit.
- "Derivative at a point" to "Definite integral as a limit of sums": no link. It comes earlier, but the definition of the integral never uses it.
- "Chain rule" to "Derivative at a point": reversed. The chain rule needs the derivative, not the other way round."""
LFIELDS="""Each link: "from", "to" (Concept ids), "why" (at most 15 words, naming what in B uses A), "page" (where that use is visible), "quote" (5 to 12 consecutive words copied exactly from that page showing the use, plain prose with no formulas)."""
EARLIER="""Also list "earlier": ideas from earlier chapters that this chapter's Concepts directly need. Each: "name", "section" (its section number, chosen from the outline), "needed_by" (list of Concept ids). Leave out ideas everyone starting this chapter obviously has, such as sets or functions."""
NOTE="Write maths in names, sentences and questions as plain Unicode, not LaTeX. "
def oneshot(size,outline,chapter):
    return f"""{CONCEPT.format(size=SIZES[size])}

{LINK}

{EARLIER}

Outline of the book up to this chapter:
{outline}

The chapter:
{chapter}

Return {{"concepts": [...], "links": [...], "earlier": [...]}}.
{CFIELDS}
{LFIELDS}
{NOTE}"""
def links(concepts,chapter):
    c='\n'.join(f'{x["id"]}: {x["name"]}. {x["shows"]}' for x in concepts)
    return f"""Find the prerequisite links between the Concepts below, using the chapter they came from.

{LINK}

Concepts:
{c}

The chapter:
{chapter}

Work through the Concepts one at a time. For each, ask which of the others its explanation or proof directly uses.
Return {{"links": [...]}}.
{LFIELDS}
{NOTE}"""
