"""Downloads the Prague building sheets (Budovy 3D, IPR Praha, CC BY 4.0) into ./zg3d"""
import os,requests,concurrent.futures as cf
os.makedirs('zg3d',exist_ok=True)
P=requests.post('https://geoportalpraha.cz/backend/selectmongo',json={'id':'7e6316e95cfe4f36ae06bbfb687bf34b'},timeout=30).json()[0]['onlineSources']
def g(x):
    o=f"zg3d/{x['title']}.zip"
    if not os.path.exists(o):
        with requests.get(x['URL'],stream=True,timeout=60) as r:
            r.raise_for_status()
            with open(o+'.t','wb') as w:
                for c in r.iter_content(1<<20): w.write(c)
        os.rename(o+'.t',o)
with cf.ThreadPoolExecutor(5) as ex: print(len(list(ex.map(g,[x for x in P if x.get('filename')=='Multipatch']))),'sheets')
