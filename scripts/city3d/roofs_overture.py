"""Croatian cities without an open 3D city model: Overture Maps footprints (OpenStreetMap and Microsoft, ODbL) -> the same roofs.pkl as roofs.py.
Heights come from the number of floors where OpenStreetMap has it, otherwise from neighbours of a similar size. Run with CITY=<name> and the LAT of that city"""
import os,re,io,sys,math,pickle,collections,concurrent.futures as cf,numpy as np,requests,shapely,mapbox_earcut as ec,pyarrow as pa,pyarrow.compute as pc,pyarrow.parquet as pq
from scipy.spatial import cKDTree
from roofs import project,finish,M
RELEASE='2026-12-16.0'

# west, east, south, north | centre | LAT, the same as `latitude` in src/services/cities.ts
CITIES={'rijeka':((14.27,14.62,45.24,45.42),(14.4422,45.3271),45.33),'split':((16.37,16.56,43.48,43.56),(16.4402,43.5081),43.51),'osijek':((18.58,18.78,45.52,45.585),(18.6800,45.5600),45.56),
    'pula':((13.80,13.90,44.835,44.91),(13.8470,44.8690),44.87),'zadar':((15.19,15.29,44.08,44.16),(15.2241,44.1157),44.12),'dubrovnik':((18.05,18.14,42.625,42.685),(18.1105,42.6410),42.65),
    'sibenik':((15.86,15.945,43.70,43.76),(15.8900,43.7350),43.73),'karlovac':((15.51,15.60,45.455,45.52),(15.5550,45.4910),45.49),'sisak':((16.33,16.42,45.43,45.51),(16.3730,45.4850),45.48)}
(WEST,EAST,SOUTH,NORTH),CENTER,LAT=CITIES[os.environ['CITY']]
assert float(os.environ.get('LAT',0))==LAT,f'run with LAT={LAT}'
URL='https://overturemaps-us-west-2.s3.amazonaws.com/'; S=requests.Session(); S.mount('https://',requests.adapters.HTTPAdapter(pool_maxsize=64,max_retries=3))
class Remote(io.RawIOBase):
    """A file on S3 that is read by ranges"""
    def __init__(s,key,size): s.key,s.size,s.at=key,size,0
    def readable(s): return True
    def seekable(s): return True
    def tell(s): return s.at
    def seek(s,to,whence=0): s.at=to+(0,s.at,s.size)[whence]; return s.at
    def readinto(s,b): d=s.read(len(b)); b[:len(d)]=d; return len(d)
    def read(s,n=-1):
        n=min(s.size-s.at,s.size if n<0 else n)
        if n<=0: return b''
        r=S.get(URL+s.key,headers={'Range':f'bytes={s.at}-{s.at+n-1}'},timeout=60); r.raise_for_status(); s.at+=len(r.content); return r.content
def groups(key):
    m=pq.ParquetFile(Remote(*key)).metadata; at={m.schema.column(i).path:i for i in range(m.num_columns)}; out=[]
    for g in range(m.num_row_groups):
        s=lambda c: m.row_group(g).column(at['bbox.'+c]).statistics
        if s('xmin').min<EAST and s('xmax').max>WEST and s('ymin').min<NORTH and s('ymax').max>SOUTH: out.append((key,g))
    return out
def rows(job):
    t=pq.ParquetFile(Remote(*job[0])).read_row_group(job[1],columns=['bbox','geometry','height','num_floors','class','subtype']); b=t['bbox'].combine_chunks()
    x,y=pc.struct_field(b,'xmin'),pc.struct_field(b,'ymin')
    return t.filter(pc.and_(pc.and_(pc.greater(x,WEST),pc.less(x,EAST)),pc.and_(pc.greater(y,SOUTH),pc.less(y,NORTH))))
def download():
    keys=[]; token={}
    while True:
        x=S.get(URL,params={'list-type':2,'prefix':f'release/{RELEASE}/theme=buildings/type=building/',**token},timeout=30).text
        keys+=[(k,int(n)) for k,n in re.findall(r'<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>',x)]; more=re.search(r'<NextContinuationToken>([^<]+)',x)
        if not more: break
        token={'continuation-token':more[1]}
    with cf.ThreadPoolExecutor(32) as ex: return pa.concat_tables(ex.map(rows,[j for g in ex.map(groups,keys) for j in g]))
ONE_FLOOR={'garage','garages','shed','shelter','roof','carport','hut','kiosk','service','storage_tank'}; HALLS={'warehouse','industrial','retail','supermarket','commercial','sports_hall','hangar','manufacture'}
def heights(t,xy,area):
    """Metres to the eaves"""
    floors=np.array([f or 0 for f in t['num_floors'].to_pylist()],float); known=np.array([h or 0 for h in t['height'].to_pylist()],float); kind=t['class'].to_pylist()
    has=np.flatnonzero((floors>0)&(area>60)); tree=cKDTree(xy[has]); core=np.hypot(*(xy-project(np.array([[*CENTER,0.]]),'4326')[0,:2]*M/10).T)
    dist,near=tree.query(xy,k=12); out=np.zeros(len(xy))
    for i in range(len(xy)):
        f=floors[i]; c=kind[i]
        if known[i]>2: out[i]=known[i]; continue
        if not f:
            if c in ('church','cathedral'): out[i]=13; continue
            if c in ONE_FLOOR or area[i]<35: out[i]=2.8; continue
            if c in HALLS or (c is None and area[i]>1500): out[i]=8; continue
            n=has[near[i][dist[i]<160]]; n=n[(area[n]>area[i]*.55)&(area[n]<area[i]*1.8)]
            f=np.median(floors[n]) if len(n)>2 else 4.5 if core[i]<900 and area[i]>110 else 4 if c=='apartments' or area[i]>420 else 2
        out[i]=f*3+.8
    return out
def roof(ring,h,area):
    """Hipped roof on a small four-sided house, a flat one elsewhere"""
    p=ring[:-1]
    if len(p)==4 and 45<area<420 and h<20:
        a,b=[np.linalg.norm(p[(k+1)%4]-p[k]) for k in(0,1)]; p=p if a<=b else np.roll(p,-1,0); short,long=min(a,b),max(a,b)
        if short>4:
            up=h+short/2*.55; m0,m1=(p[0]+p[1])/2,(p[2]+p[3])/2; inset=min(.45*short/long,.42); r0,r1=m0+(m1-m0)*inset,m1+(m0-m1)*inset
            q=lambda v,z:[v[0],v[1],z]; A,B,C,D=[q(v,h) for v in p]; R,Q=q(r0,up),q(r1,up)
            return np.array([[A,B,R],[B,C,Q],[B,Q,R],[C,D,Q],[D,A,R],[D,R,Q]])
    return None
if __name__=='__main__':
    t=download(); g=shapely.make_valid(shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))); T=collections.defaultdict(list)
    def metres(c): return project(np.c_[c,np.zeros(len(c))],'4326')[:,:2]*M/10
    g=shapely.simplify(shapely.transform(g,metres),.35); area=shapely.area(g); xy=shapely.get_coordinates(shapely.centroid(g)); h=heights(t,xy,area); hips=0
    for i,shape in enumerate(g):
        for part in shapely.get_parts(shape):
            if part.geom_type!='Polygon' or part.area<14: continue
            tri=roof(shapely.get_coordinates(part.exterior),h[i],part.area) if not len(part.interiors) else None; hips+=tri is not None
            if tri is None:
                rings=[shapely.get_coordinates(r)[:-1] for r in [part.exterior,*part.interiors]]; v=np.concatenate(rings); o=v[0]
                k=np.asarray(ec.triangulate_float64(v-o,np.cumsum([len(r) for r in rings]).astype(np.uint32))).reshape(-1,3)
                if not len(k): continue
                tri=np.c_[v,np.full(len(v),h[i])][k]
            r=finish(tri/[M/10,M/10,1],0,0)
            if r: T[r[0],r[1]].append(r[2:])
    pickle.dump(dict(T),open('roofs.pkl','wb')); print('buildings',sum(map(len,T.values())),'hipped',hips,'tiles',len(T),'heights',np.percentile(h,[5,50,90,99,100]).round(1))
