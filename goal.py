# PROTOTYPE: draft a Concept Map from a goal alone, no Source
import sys,json; from lib import *; import prompts as P
tag,model,goal=sys.argv[1:]
F=P.CFIELDS.replace(', "section" (the book\'s section number), "pages" (the page numbers, from the <page n> tags, where it is explained), "quote" (5 to 12 consecutive words copied exactly from the page where it is introduced, plain prose with no formulas)','')
L='Each link: "from", "to" (Concept ids), "why" (at most 15 words, naming what in B uses A).'
pr=f"""A learner has this goal and no textbook yet:

{goal}

Draft a Concept Map that takes them from what they already know to the goal.

{P.CONCEPT.format(size=P.SIZES['fine']).replace('the way the book does','with its standard name').replace('the chapter','the goal')}

{P.LINK}

Return {{"concepts": [...], "links": [...], "assumed": [ideas you took as already known, as strings]}}.
{F}
{L}
{P.NOTE}"""
txt,meta=call(model,P.SYS,pr); d=parse(txt); d['meta']=meta|{'model':model,'goal':goal}
json.dump(d,open(H/f'goals/{tag}.json','w'),indent=1,ensure_ascii=False)
print(tag,len(d['concepts']),len(d['links']),meta)
for c in d['concepts']: print(' ',c['id'],c['name'])
print('  assumed:',d['assumed'])
