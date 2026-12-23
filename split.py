import pypdfium2 as p
S={'hungerford':[259,261,266,267,270,274,283,288,291,292],'lecun':[1,2,3,6],'judson':[44,45,59,88,141,148]}
for k,v in S.items():
    s=p.PdfDocument(k+'.pdf'); d=p.PdfDocument.new(); d.import_pages(s,[i-1 for i in v]); d.save(f'sub-{k}.pdf'); print(k,len(d),d[0].get_size())
