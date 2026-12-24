import pyarrow.parquet as pq,io,json,random
from PIL import Image,ImageOps
t=pq.read_table('data/middle.parquet').to_pylist(); random.seed(7); random.shuffle(t)
rows=[]
for i,r in enumerate(t):
    im=Image.open(io.BytesIO(r['student_scratchwork']['bytes'])).convert('RGB'); r['size']=im.size
    im.save(f'img/{i:03d}.png'); r.pop('student_scratchwork'); r['i']=i; rows.append(r)
json.dump(rows,open('data/rows.json','w'),ensure_ascii=False,indent=1)
from statistics import median
print(len(rows),median(r['size'][0] for r in rows),median(r['size'][1] for r in rows))
for s in range(0,48,12):
    W=Image.new('RGB',(1800,1500),'white')
    from PIL import ImageDraw
    d=ImageDraw.Draw(W)
    for k in range(12):
        im=ImageOps.contain(Image.open(f'img/{s+k:03d}.png'),(440,470)); x,y=(k%4)*450,(k//4)*500
        W.paste(im,(x,y+20)); d.text((x,y),str(s+k),fill='red')
    W.save(f'data/sheet{s//12}.png')
for r in rows[:48]: print(r['i'],'|',r['question'][:160].replace('\n',' '),'| ans',r['answer'],'| student',r['student_answer'],'|',r['error_explanation'][:160].replace('\n',' '))
