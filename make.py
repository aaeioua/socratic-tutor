# PROTOTYPE, throwaway. Clean crop, phone-like photo, and a version with a smudged patch.
import numpy as np,random,os
from PIL import Image,ImageFilter,ImageOps
IDS=[5,6,9,10,11,12,13,14,16,17,18,19,22,24,26,30,32,33,35,38,40,42,44,47]
SM=[9,12,14,17,30,42,44,47]
for d in('clean','photo','smudge'): os.makedirs(f'img/{d}',exist_ok=True)
for i in IDS:
    im=Image.open(f'img/{i:03d}.png').convert('RGB'); b=ImageOps.invert(im.convert('L')).point(lambda v:255 if v>60 else 0).getbbox()
    m=80; im=im.crop((max(0,b[0]-m),max(0,b[1]-m),min(im.width,b[2]+m),min(im.height,b[3]+m)))
    im.thumbnail((1500,1500)); im.save(f'img/clean/{i:03d}.jpg',quality=92)
    rng=np.random.default_rng(i); w,h=im.size
    def photo(im):
        k=lambda s:rng.uniform(-s,s)
        q=[k(.04)*w,k(.04)*h,k(.04)*w,h+k(.04)*h,w+k(.04)*w,h+k(.04)*h,w+k(.04)*w,k(.04)*h]
        p=im.transform((w,h),Image.QUAD,q,Image.BICUBIC,fillcolor='white').rotate(k(5),expand=True,fillcolor='white',resample=Image.BICUBIC)
        p=p.resize((p.width*6//10,p.height*6//10)).filter(ImageFilter.GaussianBlur(0.9))
        a=np.asarray(p).astype(float); H,W=a.shape[:2]
        a=70+a*.62; gx=np.linspace(1.08,.62,W)[None,:,None]; gy=np.linspace(1.05,.85,H)[:,None,None]
        a=a*gx*gy*np.array([1,.97,.88])+rng.normal(0,7,a.shape)
        return Image.fromarray(a.clip(0,255).astype('uint8'))
    photo(im).save(f'img/photo/{i:03d}.jpg',quality=60)
    if i in SM:
        s=im.copy(); box=(int(w*.35),int(h*.35),int(w*.75),int(h*.75)); s.paste(s.crop(box).filter(ImageFilter.GaussianBlur(28)),box); s.save(f'img/smudge/{i:03d}.jpg',quality=90)
