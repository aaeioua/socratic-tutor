# PROTOTYPE, throwaway: extract a chapter while the map already holds Concepts. One request that matches and extracts.
# python3 extract.py <tag> <model> <existing: file[:prefix],...> <book> <first> <last> [pending.json]
import sys,json,signal,pathlib
T=pathlib.Path(__file__).parent.parent.parent/'concept-map-trial'; sys.path.insert(0,str(T))
import lib,prompts2 as P; from lib import *
lib.H=T; (T/'empty').mkdir(exist_ok=True)
tag,model,ex,book,a,b=sys.argv[1:7]; a,b=int(a),int(b); pend=json.load(open(sys.argv[7])) if len(sys.argv)>7 else []
have=[]
for i,e in enumerate(ex.split(',')):
    f,_,pre=e.partition(':'); d=json.load(open(f)); d=d if isinstance(d,list) else d['concepts']
    have+=[c for c in d if c['id'].startswith(pre)]
for i,c in enumerate(have): c['mid']=f'm{i+1}'
def line(c): return f'{c["mid"]}: {c["name"]}. {c["shows"]}'+(f' Parts: {"; ".join(c["parts"])}.' if c.get('parts') else '')
MATCH=f"""The learner's map already holds these Concepts, from other material or an earlier reading of this chapter:
{chr(10).join(line(c) for c in have)}

First decide what this chapter teaches that is already on the map.
- A Concept is already on the map when a learner who had shown everything its "Can ..." sentence says would also pass your question on the chapter's version. Different names, notation or proofs don't matter.
- The same word in a different setting is a different Concept: a result about one kind of object doesn't cover the matching result about another.
- If the chapter's idea is only one piece of a Concept on the map, that is a match too. If the chapter treats several Concepts on the map as one, match each of them.
- Never match on a shared topic alone. When unsure, don't match.
- List every match, however many there are, including Concepts the chapter treats briefly but does teach.
Then make new Concepts. First settle which 3 to 5 Concepts you would give for this chapter if the map were empty. Any of those that no Concept on the map covers is a new Concept. Nothing else is: don't add a side result, a corollary or a single proof just because the map lacks it. A theorem with its own name among your 3 to 5 is a new Concept, never something a matched Concept "adds". If everything is covered, make none."""
P.SIZE="This is one part of a longer chapter. Give between 3 and 5 Concepts for this part: only the ones a learner must come away with. Every numbered section that teaches something needs at least one."
PEND='' if not pend else f"""
Later chapters rely on these ideas from this chapter. For each, say which Concept, matched or new, a learner needs for it:
{chr(10).join(f'{p["pid"]}: {p["name"]} (section {p["section"]})' for p in pend)}
"""
ol='\n'.join(f'{"  "*(l-1)}{t} (page {p})' for l,t,p in outline(book) if p<=b and l<=3)
pr=f"""{P.CONCEPT.format(size=P.SIZE)}

{MATCH}

{P.LINK}

{P.GRADE}

{P.EARLIER}
{PEND}
Outline of the book up to this chapter:
{ol}

The chapter:
{pages(book,a,b)}

Return {{"matched": [...], "concepts": [...], "links": [...], "earlier": [...]{', "relied_on": [...]' if pend else ''}}}.
Each matched: "id" (m1, m2, ...), "section", "quote" (5 to 12 consecutive words copied exactly from where this chapter teaches it, plain prose with no formulas), "adds" (what this chapter teaches about it that its sentence and Parts don't cover and a learner must come away with, at most 15 words, or "" if nothing).
{P.CFIELDS}
{P.LFIELDS} Also "strength". Links may join matched and new Concepts; leave out links between two matched ones.
{'Each relied_on: "pid", "concept" (an m or c id, or null if none covers it).' if pend else ''}
{P.NOTE}"""
signal.alarm(600)
txt,meta=call(model,P.SYS,pr); d=parse(txt)
if d is None: print(tag,'FAILED',str(meta)[:400],(txt or '')[:200]); sys.exit(1)
n={c['mid']:c['name'] for c in have}|{c['id']:c['name'] for c in d['concepts']}
d['meta']=meta|{'model':model,'existing':ex,'book':book,'range':[a,b]}; d['names']=n; json.dump(d,open(f'runs/{tag}.json','w'),indent=1,ensure_ascii=False)
out=[f"## {tag} {meta.get('cost')} {meta.get('s')}s in {meta.get('in')} | had {len(have)}, matched {len(d['matched'])}, new {len(d['concepts'])}"]
for m in d['matched']: out.append(f"  = {m['id']} {n.get(m['id'],'?? BAD ID')} [{m['section']}] adds: {m['adds']}")
for c in d['concepts']: out.append(f"  + {c['id']} [{c['section']}] {c['name']} | {c['shows']}")
out.append('  links must: '+'; '.join(f"{n.get(l['from'],l['from'])} > {n.get(l['to'],l['to'])}" for l in d['links'] if l.get('strength')=='must'))
for r in d.get('relied_on',[]): out.append(f"  relied {next((p['name']+' '+p['section'] for p in pend if p['pid']==r['pid']),r['pid'])} -> {n.get(r['concept'],r['concept'])}")
print('\n'.join(out))
