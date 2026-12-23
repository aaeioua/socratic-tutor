# PROTOTYPE: print a map compactly
import json,sys
for t in sys.argv[1:]:
    d=json.load(open(f'runs/{t}.json')); n={c['id']:c['name'] for c in d.get('concepts',[])}
    print(f'\n##### {t}')
    for c in d.get('concepts',[]): print(f"  {c['id']:4} {c.get('section','')} {c.get('pages','')} {c['name']}")
    print('  links:', '; '.join(f"{l['from']}>{l['to']}" for l in d.get('links',[])))
    print('  earlier:', '; '.join(f"{e['name']} [{e['section']}]>{','.join(e['needed_by'])}" for e in d.get('earlier',[])))
