# PROTOTYPE: pack viewer.html, its data, images and KaTeX into one file
import re,base64,json,pathlib
b=lambda p: base64.b64encode(pathlib.Path(p).read_bytes()).decode(); K='vendor/x-katex-0.16.22/package/dist/'
css=pathlib.Path(K+'katex.min.css').read_text()
css=re.sub(r'src:url\((fonts/[^)]+\.woff2)\)[^;}]*',lambda m:f'src:url(data:font/woff2;base64,{b(K+m[1])}) format("woff2")',css)
data=pathlib.Path('data.js').read_text()
data=re.sub(r'"img": "pages/([^"]+)\.png"',lambda m:f'"img": "data:image/jpeg;base64,{b(f"tmp/jpg/{m[1]}.jpg")}"',data)
js=lambda s:'<script>'+s.replace('</script','<\\/script')+'</script>'
h=pathlib.Path('viewer-src.html').read_text()
h=h.replace(f'<link rel="stylesheet" href="{K}katex.min.css">','<style>'+css+'</style>')
for src,txt in [(K+'katex.min.js',None),('vendor/x-marked-15.0.12/package/marked.min.js',None),('data.js',data),('notes.js',None)]:
    tag=f'<script src="{src}"></script>'; assert tag in h,src; h=h.replace(tag,js(txt or pathlib.Path(src).read_text()))
pathlib.Path('viewer.html').write_text(h); print(round(len(h)/1e6,1),'MB; external refs left:',re.findall(r'(?:src|href)="(?!data:)[^"$]{1,60}"',h)[:3])
