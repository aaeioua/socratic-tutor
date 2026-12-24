# PROTOTYPE, throwaway. One request that turns a book's own contents into a list of chapters.
# python3 contents.py <case> <model>
import sys, json, pathlib, signal
S = pathlib.Path(__file__).parent
M = S.parent.parent
sys.path.insert(0, str(M / 'concept-map-trial'))
import lib
lib.H = M / 'concept-map-trial'
case, model = sys.argv[1:3]
signal.alarm(170)
T = M / 'concept-map-trial/text'

def first(book, n):
    return '\n'.join(f'<page pdf="{i}">\n{(T / book / f"p{i:03d}.md").read_text()[:6000]}\n</page>' for i in range(1, n + 1))

SYS = 'You prepare books for a tutoring app. Reply with one JSON object and nothing else.'
KIND = '''"kind" is one of:
- "chapter": teaches the subject. Appendices that teach background are chapters too.
- "answers": answers, hints or solutions
- "index": an index, glossary of notation, contents list or bibliography
- "other": cover, preface, licence, notes to the instructor, a part's title page'''

if case.endswith('-outline'):
    b = case[:-8]
    o = json.loads((S.parent / 'out/linalg/outline.json').read_text()) if b == 'linalg' else json.loads((T / f'{b}-outline.json').read_text())
    ol = '\n'.join(f'{i}: {"  " * (x["level"] - 1)}{x["title"]}' + (f' (page {x["pageIndex"] + 1})' if 'pageIndex' in x else '') for i, x in enumerate(o))
    pr = f'''The outline of a book, one numbered entry a line:

{ol}

Which entries are the book's chapters, meaning the units a learner would study one at a time? They may sit below parts. Every page of the book must belong to exactly one entry you list, so also list the entries that are not chapters but come before, between or after them. Don't list sections inside a chapter.
{KIND}
Return {{"entries": [{{"n": <entry number>, "kind": ...}}]}}.'''
else:
    pr = f'''The first pages of a document, as read by a parser. It has no outline of its own.

{first(case, {'hungerford': 24, 'lecun': 9}[case])}

If these pages hold a contents list, turn it into the list of the book's chapters, meaning the units a learner would study one at a time, with the page number printed beside each. Also list what comes after the chapters, such as answers and the index. Don't list sections inside a chapter. If it has no contents list, return an empty list.
{KIND}
Return {{"entries": [{{"title": ..., "page": <printed page number>, "kind": ...}}]}}.'''
txt, meta = lib.call(model, SYS, pr)
d = lib.parse(txt)
out = S.parent / 'out/contents'
out.mkdir(exist_ok=True)
(out / f'{case}-{model}.json').write_text(json.dumps({'reply': d, 'raw': None if d else txt, 'meta': meta}, indent=1))
print('##', case, model, {k: meta.get(k) for k in ('s', 'cost', 'in', 'out')})
if d is None:
    print('FAILED', txt, meta)
elif case.endswith('-outline'):
    for k in ('chapter', 'answers', 'index', 'other'):
        print(' ', k, [f"{'?' if e['n'] >= len(o) else o[e['n']]['title'][:28]}" for e in d['entries'] if e['kind'] == k])
else:
    for e in d['entries']:
        print('  ', e['page'], e['kind'], e['title'])
