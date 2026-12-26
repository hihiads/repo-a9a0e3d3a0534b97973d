"""Tile: u32 buildings, vertices, triangles, trees | u16 vertices per building | u16 triangles per building | i16 x,y,z (delta) | u16 a,b,c (index inside the building, delta to a) | u16 tree x, y (0.4 m), height (0.2 m)
Buildings go from the largest to the smallest, so a far tile can draw only the first part."""
import pickle,gzip,os,json,numpy as np,concurrent.futures as cf,shutil
def d(v,f): v=v.copy(); o=v.copy(); o[1:]-=v[:-1]; o[f]=v[f]; return (o&0xffff).astype('<u2')
def one(a):
    (x,y),bs=a; bs=sorted(bs,key=lambda b:-b[2]*b[3]); bs=[b for b in bs if len(b[0])<65000 and np.abs(b[0]).max()<32000]
    vc=np.array([len(b[0]) for b in bs]); tc=np.array([len(b[1]) for b in bs]); V=np.concatenate([b[0] for b in bs]); I=np.concatenate([b[1] for b in bs])
    fv=np.r_[0,np.cumsum(vc)[:-1]]; ft=np.r_[0,np.cumsum(tc)[:-1]]
    tr=np.load(f'trees/{x}-{y}.npy'); raw=np.array([len(bs),len(V),len(I),len(tr)],'<u4').tobytes()+vc.astype('<u2').tobytes()+tc.astype('<u2').tobytes()+b''.join(d(V[:,k],fv).tobytes() for k in range(3))
    raw+=d(I[:,0],ft).tobytes()+((I[:,1]-I[:,0])&0xffff).astype('<u2').tobytes()+((I[:,2]-I[:,0])&0xffff).astype('<u2').tobytes()
    raw+=tr.astype('<u2').T.tobytes()
    z=gzip.compress(raw,9,mtime=0); open(f'tiles/{x}-{y}.bin','wb').write(z); return len(raw),len(z),x,y
if __name__=='__main__':
    shutil.rmtree('tiles',ignore_errors=True); os.mkdir('tiles'); T=pickle.load(open('roofs.pkl','rb'))
    T={k:v for k,v in T.items() if sum(b[2] for b in v)>300}
    with cf.ProcessPoolExecutor(4) as ex: r=list(ex.map(one,T.items(),chunksize=8))
    s=sorted(x[1] for x in r); print(len(r),'plocica, ukupno MB',sum(s)/1e6,'medijan kB',s[len(s)//2]/1e3,'najveca',s[-1]/1e3)
    json.dump(sorted(f'{x}-{y}' for _,_,x,y in r),open('index.json','w'))
