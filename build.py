# PROTOTYPE: joins the main-screen prototype's CSS, Concepts and pages with src.html and app.js into one file.
import re
old=open('../main-screen-trial/index.html').read()
css=re.search(r'<style>(.*?)</style>',old,re.S).group(1)
data=re.search(r'const DATA=.*',old).group(0)
h=open('src.html').read().replace('/*OLDCSS*/',css).replace('/*DATA*/',data).replace('/*APP*/',open('app.js').read())
open('index.html','w').write(h); print(len(h))
