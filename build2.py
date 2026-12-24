import zipfile
a=zipfile.ZipFile('../out/data.zip'); f=zipfile.ZipFile('../out/full.zip')
with zipfile.ZipFile('../out/built2.zip','w',zipfile.ZIP_STORED) as o:
    for n in a.namelist(): o.writestr(n,a.read(n))
    o.write('../out/storage.jsonl','_storage/documents.jsonl')
    for n in f.namelist():
        if n.startswith('_storage/kg'): o.writestr(n.rsplit('.',1)[0],f.read(n))
