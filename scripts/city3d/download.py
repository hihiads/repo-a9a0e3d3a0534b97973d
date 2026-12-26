"""Downloads the ZG3D 2022 districts (Grad Zagreb, Otvorena dozvola) into ./zg3d"""
import json,requests,concurrent.futures as cf,os,zipfile
os.makedirs('zg3d',exist_ok=True)
P=requests.get('https://data.zagreb.hr/api/3/action/package_search',params={'q':'zg3d','rows':100},timeout=30).json()['result']['results']
js=[]
for p in P:
    if 'gradska-cetvrt' not in p['name']: continue
    r=[x for x in p['resources'] if x['format']=='SHP'];d=[x for x in r if 'data.zagreb.hr' in x['url']]
    js.append((p['name'].replace('zg3d-gradska-cetvrt-','').replace('-2022',''),d[0]['url'] if d else None,[x['url'] for x in p['resources'] if x['format']=='FGDB'][:1]))
def g(j):
    n,u,f=j;u=u or f[0]
    o=f'zg3d/{n}.zip'
    if not os.path.exists(o):
        with requests.get(u,stream=True,timeout=60) as r:
            r.raise_for_status()
            with open(o+'.t','wb') as w:
                for c in r.iter_content(1<<20): w.write(c)
        os.rename(o+'.t',o)
    z=zipfile.ZipFile(o);return n,os.path.getsize(o)>>20,[(i.filename[-40:],i.file_size>>20) for i in z.infolist()][:6]
with cf.ThreadPoolExecutor(6) as ex:
    for f in [ex.submit(g,j) for j in js]:
        try: print(*f.result())
        except Exception as e: print('GRESKA',str(e)[:150])
