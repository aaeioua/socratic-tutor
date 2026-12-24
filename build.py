import zipfile
a=zipfile.ZipFile('../out/data.zip'); f=zipfile.ZipFile('../out/full.zip')
with zipfile.ZipFile('../out/built.zip','w',zipfile.ZIP_STORED) as o:
    for n in a.namelist(): o.writestr(n,a.read(n))
    for n in f.namelist():
        if n.startswith('_storage/'): o.writestr(n,f.read(n))
