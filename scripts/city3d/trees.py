"""Trees per z15 tile from the Meta/WRI canopy height map v2 (CC BY 4.0): local height maxima outside buildings"""
import os; os.makedirs('trees',exist_ok=True)
import rasterio,numpy as np,time,pickle,os,concurrent.futures as cf,sys
from rasterio.windows import Window
from scipy.ndimage import gaussian_filter,maximum_filter,binary_dilation
from PIL import Image,ImageDraw
B='/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/'
qk=lambda x,y,z=10:''.join(str(((x>>i)&1)+2*((y>>i)&1)) for i in range(z-1,-1,-1))
S=1024  # pixels per tile
from roofs import M
DM=M/S  # dm per pixel
def one(a):
    (x,y),bs=a; o=f'trees/{x}-{y}.npy'
    if os.path.exists(o): return len(np.load(o))
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MULTIRANGE='YES',GDAL_HTTP_MAX_RETRY='3',GDAL_HTTP_RETRY_DELAY='1'):
        with rasterio.open(B+qk(x>>5,y>>5)+'.tif') as d: h=d.read(1,window=Window((x&31)*S,(y&31)*S,S,S)).astype('f4')
    im=Image.new('1',(S,S)); dr=ImageDraw.Draw(im)
    for V,I,_,_ in bs:
        P=V[:,:2]/DM
        for t in I: dr.polygon([tuple(P[t[0]]),tuple(P[t[1]]),tuple(P[t[2]])],fill=1)
    free=~binary_dilation(np.array(im),iterations=1); s=gaussian_filter(h,1.1)+np.random.default_rng(x*y).random(h.shape)*1e-3
    for gap in(7,9,11,13,17,21):
        yy,xx=np.nonzero((maximum_filter(s,gap)==s)&(h>=4)&free)
        if len(yy)<=1800: break
    p=np.random.default_rng(1).permutation(len(yy))[:2200]; yy,xx=yy[p],xx[p]
    np.save(o,np.stack([(xx+.5)*DM/4,(yy+.5)*DM/4,np.minimum(h[yy,xx],45)*5],1).round().astype('u2')); return len(yy)
if __name__=='__main__':
    t=time.time(); T=pickle.load(open('roofs.pkl','rb')); T={k:v for k,v in T.items() if sum(b[2] for b in v)>300}; n=[];bad=0
    ex=cf.ProcessPoolExecutor(8); fs=[ex.submit(one,i) for i in T.items()]
    try:  # stops after 88 s and keeps finished tiles; run again until every tile is done
        for f in cf.as_completed(fs,timeout=88):
            try: n.append(f.result())
            except Exception as e: bad+=1; last=e
    except cf.TimeoutError: pass
    print(len(n),'od',len(T),'stabala',sum(n),'gresaka',bad,bad and str(last)[:200],round(time.time()-t)); sys.stdout.flush(); ex.shutdown(wait=False,cancel_futures=True); os._exit(0)
