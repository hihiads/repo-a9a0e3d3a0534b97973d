"""ZG3D 2022 (Grad Zagreb, Otvorena dozvola) -> roofs per building in z15 tiles; the client extrudes the walls."""
import glob,zipfile,struct,os,math,collections,concurrent.futures as cf,pickle,time
import numpy as np, shapely, mapbox_earcut as ec
from pyogrio.raw import read
Z=15; N=2**Z; REC=np.dtype([('h','V9'),('n','<u4'),('p','<f8',(4,3))])
def project(c,crs):
    if '3765' in str(crs):
        from pyproj import Transformer
        c[:,0],c[:,1]=Transformer.from_crs(3765,4326,always_xy=True).transform(c[:,0],c[:,1])
    r=np.radians(c[:,1]); return np.stack([(c[:,0]+180)/360*N,(1-np.arcsinh(np.tan(r))/math.pi)/2*N,c[:,2]],1)
M=40075016.686*math.cos(math.radians(45.81))/N*10   # dm per tile (0.2 % off at the city's edges)
def finish(P,z0,h2):
    """P: (n,3,3) roof triangles, x y in tiles, z metres"""
    c=P[...,:2].reshape(-1,2).mean(0); tx,ty=int(c[0]),int(c[1])
    Q=np.stack([(P[...,0]-tx)*M,(P[...,1]-ty)*M,(P[...,2]-z0)*10],-1).round().astype(np.int32)
    Q=Q[Q[...,2].max(1)>12]
    if not len(Q): return None
    a=(Q[:,1,0]-Q[:,0,0])*(Q[:,2,1]-Q[:,0,1])-(Q[:,1,1]-Q[:,0,1])*(Q[:,2,0]-Q[:,0,0])
    Q=np.where((a>0)[:,None,None],Q[:,::-1],Q); Q=Q[a!=0]; area=np.abs(a).sum()/200
    if area<14 or not len(Q): return None
    V,ix=np.unique(Q.reshape(-1,3),axis=0,return_inverse=True); I=ix.reshape(-1,3).astype(np.int32); I=I[np.unique(np.sort(I,1),axis=0,return_index=True)[1]]
    h=V[:,2].max()/10
    return None if h<2.2 or h>240 else (tx,ty,V,I,area,h)
def chunk(a):
    path,skip,n=a; m,_,g,_=read(path,columns=[],skip_features=skip,max_features=n); out=[];bad=0
    g=[None if w is None else bytes(w) for w in g]
    G=shapely.from_wkb(np.array([w if w and (w[1]&15)==6 else None for w in g],dtype=object),on_invalid='ignore')
    parts,own=shapely.get_parts(G,return_index=True); rings,pr=shapely.get_rings(parts,return_index=True); xyz,ri=shapely.get_coordinates(rings,include_z=True,return_index=True)
    tins=[(i,w) for i,w in enumerate(g) if w and (w[1]&15)==0 and struct.unpack('<I',w[1:5])[0]%1000==16]
    C=project(xyz,m['crs']); S=np.flatnonzero(np.r_[True,ri[1:]!=ri[:-1]]); E=np.r_[S[1:],len(ri)]
    zmin=np.full(len(g),np.inf); np.minimum.at(zmin,own[pr[ri]],C[:,2]); 
    L=C*[M/10,M/10,1]; L[:,:2]-=L[S][:,:2][np.searchsorted(S,np.arange(len(C)),'right')-1]
    nx=np.r_[L[1:],L[:1]]; w=np.ones(len(C),bool); w[E-1]=False; cr=np.cross(L,nx)*w[:,None]; nn=np.add.reduceat(cr,S,axis=0); ln=np.linalg.norm(nn,axis=1)
    first=np.r_[True,pr[1:]!=pr[:-1]]; roof=np.zeros(len(parts),bool); ok=(ln>.04)&(np.abs(nn[:,2])>.12*ln)&first; roof[pr[ok]]=True
    B=collections.defaultdict(list); fr=np.flatnonzero(first); nr=np.r_[fr[1:],len(pr)]-fr
    for k in np.flatnonzero(roof):
        i=fr[k]; o=own[k]
        rs=[C[S[j]:E[j]-1] for j in range(i,i+nr[k])]
        if len(rs)==1:
            r=rs[0]; r=r[np.r_[True,np.any(r[1:]!=r[:-1],1)]]
            if len(r)>3 and (r[0]==r[-1]).all(): r=r[:-1]
            if len(r)==3: B[o].append(r[None]);continue
            if len(r)<3: continue
            rs=[r]
        v=np.concatenate(rs); q=(v[:,:2]-v[0,:2])*M; t=ec.triangulate_float64(q,np.cumsum([len(r) for r in rs]).astype(np.uint32)); 
        if len(t): B[o].append(v[np.asarray(t).reshape(-1,3)])
    for i,w in tins:
        T=np.frombuffer(w,REC,offset=9)['p'][:,:3].copy(); T=project(T.reshape(-1,3),m['crs']).reshape(-1,3,3); zmin[i]=T[...,2].min()
        l=T*[M/10,M/10,1]; n=np.cross(l[:,1]-l[:,0],l[:,2]-l[:,0]); T=T[np.abs(n[:,2])>.12*np.linalg.norm(n,axis=1)+1e-9]
        if len(T): B[i].append(T)
    for i,t in B.items():
        r=finish(np.concatenate(t),zmin[i],0)
        if r: out.append(r)
    return os.path.basename(path.split('.zip')[0]),len(g),len(tins),out
if __name__=='__main__':
    import pyogrio; t=time.time(); jobs=[]
    for p in sorted(glob.glob('zg3d/*.zip')):
        zf=zipfile.ZipFile(p).namelist(); s=[f for f in zf if f.endswith('.shp')]; path='/vsizip/'+p+'/'+(s[0] if s else [f for f in zf if '.gdb/' in f][0].split('.gdb/')[0]+'.gdb')
        jobs+=[(path,i,5000) for i in range(0,pyogrio.read_info(path)['features'],5000)]
    T=collections.defaultdict(list); st=collections.defaultdict(lambda:[0,0,0,0])
    with cf.ProcessPoolExecutor(4) as ex:
        for n,c,tn,o in ex.map(chunk,jobs):
            s=st[n]; s[0]+=c; s[1]+=len(o); s[2]+=sum(len(x[3]) for x in o); s[3]+=tn
            for x in o: T[x[0],x[1]].append(x[2:])
    for n,s in st.items(): print(n,'ukupno',s[0],'zadrzano',s[1],'trokuta krova',s[2],'TIN',s[3])
    pickle.dump(dict(T),open('roofs.pkl','wb')); print(round(time.time()-t),'s plocica',len(T),'zgrada',sum(map(len,T.values())),'trokuta',sum(s[2] for s in st.values()),'najgusca',max(sum(len(b[1]) for b in v) for v in T.values()))
