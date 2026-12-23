# PROTOTYPE: the recommended recipe. Shorter list, every section covered, each link graded, one request.
from prompts import *
SIZE="Give between 5 and 10 Concepts for the whole chapter: only the ones a learner must come away with. Every numbered section that teaches something needs at least one."
GRADE="""Give every link a "strength":
- "must": a learner who does not have A cannot make sense of what B says, or cannot answer B's question.
- "helps": A is used somewhere, for example in a proof step or one example, but a learner without A could still understand B and answer its question.
Decide each pair on its own. Don't leave out a "must" link because a "helps" link seems to cover it. When two Concepts are close, check which one the other's statement is built on, not which comes later in your list."""
def recipe(outline,chapter):
    return f"""{CONCEPT.format(size=SIZE)}

{LINK}

{GRADE}

{EARLIER}

Outline of the book up to this chapter:
{outline}

The chapter:
{chapter}

Return {{"concepts": [...], "links": [...], "earlier": [...]}}.
{CFIELDS}
{LFIELDS} Also "strength".
{NOTE}"""
