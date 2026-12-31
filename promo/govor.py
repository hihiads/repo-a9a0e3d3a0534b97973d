# python3 govor.py <slug>        listens to the finished sound of work/<slug> and compares it with the script, letter by letter
# python3 govor.py file.mp3 "što bi trebalo pisati"
# Two speech models write down letters as they hear them, without a dictionary, so a wrong sound shows up as a wrong letter:
#   A  classla/wav2vec2-large-slavic-parlaspeech-hr, Croatian only, strict, but writes numbers as digits ("jedanaestica" -> "11tica")
#   B  omnilingual-asr 300M, writes numbers as words
# A word counts as wrong only as far as both mishear it. It cannot judge stress, melody or a foreign accent.
# A runs in plain numpy, because torch is far too big to install for every daily run.
import os, re, sys, json, subprocess, unicodedata
import numpy as np
from scipy.special import erf
MIN=.97; M=os.path.expanduser('~/.cache/govor/'); HF='https://huggingface.co/'
def fetch(name,url,size):
    f=M+name; os.makedirs(os.path.dirname(f),exist_ok=True)
    if not os.path.exists(f) or size and os.path.getsize(f)!=size: subprocess.run(['curl','-fsSL','--retry','5','--retry-all-errors','-m','500','-o',f,HF+url],check=True)
    assert not size or os.path.getsize(f)==size,f'{name} nije cijeli preuzet'; return f
_w=_b=None
def weights():
    global _w
    if _w: return _w
    f=fetch('model.safetensors','classla/wav2vec2-large-slavic-parlaspeech-hr/resolve/main/model.safetensors',1262012432)
    n=int.from_bytes(open(f,'rb').read(8),'little'); h=json.loads(open(f,'rb').read(8+n)[8:]); d=np.memmap(f,np.uint8,'r',8+n)
    _w={k.replace('wav2vec2.',''):np.frombuffer(d[v['data_offsets'][0]:v['data_offsets'][1]],np.float32).reshape(v['shape']) for k,v in h.items() if k!='__metadata__'}; return _w
VOC=dict(enumerate(' |_|?|a|b|c|d|e|f|g|h|i|j|k|l|m|n|o|p|q|r|s|t|u|v|w|x|y|z|ä|ü|ć|č|đ|š|ž'.split('|')))
gelu=lambda x:(x*.5*(1+erf(x*np.float32(.70710678)))).astype(np.float32)
def ln(x,k): W=_w; m=x.mean(-1,keepdims=True); return (x-m)/np.sqrt(x.var(-1,keepdims=True)+1e-5)*W[k+'.weight']+W[k+'.bias']
def lin(x,k): return x@_w[k+'.weight'].T+_w[k+'.bias']
def logprobs(x):   # x: 16 kHz mono -> log probability of every letter, one row per 20 ms
    W=weights(); h=((x-x.mean())/np.sqrt(x.var()+1e-7)).astype(np.float32)[:,None]
    for i,s in enumerate([5,2,2,2,2,2,2]):
        p=f'feature_extractor.conv_layers.{i}.'; w=W[p+'conv.weight']; c,_,k=w.shape
        q=np.lib.stride_tricks.sliding_window_view(h,k,0)[::s]; h=gelu(ln(q.reshape(len(q),-1)@w.reshape(c,-1).T+W[p+'conv.bias'],p+'layer_norm'))
    h=lin(ln(h,'feature_projection.layer_norm'),'feature_projection.projection')
    v=W['encoder.pos_conv_embed.conv.weight_v']; w=v*W['encoder.pos_conv_embed.conv.weight_g']/np.sqrt((v**2).sum((0,1),keepdims=True))
    q=np.lib.stride_tricks.sliding_window_view(np.pad(h,((64,64),(0,0))),128,0)[:len(h)]; o=[]
    for g in range(16): a=q[:,g*64:g*64+64]; o.append(a.reshape(len(a),-1)@w[g*64:g*64+64].reshape(64,-1).T)
    h=h+gelu(np.concatenate(o,1)+W['encoder.pos_conv_embed.conv.bias']); T=len(h)
    for i in range(24):
        p=f'encoder.layers.{i}.'; y=ln(h,p+'layer_norm'); Q,K,V=[lin(y,p+f'attention.{n}_proj').reshape(T,16,64).transpose(1,0,2) for n in 'qkv']
        a=Q@K.transpose(0,2,1)/8; a=np.exp(a-a.max(-1,keepdims=True)); a/=a.sum(-1,keepdims=True); h=h+lin((a@V).transpose(1,0,2).reshape(T,1024),p+'attention.out_proj')
        h=h+lin(gelu(lin(ln(h,p+'final_layer_norm'),p+'feed_forward.intermediate_dense')),p+'feed_forward.output_dense')
    z=lin(ln(h,'encoder.layer_norm'),'lm_head'); z=z-z.max(-1,keepdims=True); return z-np.log(np.exp(z).sum(-1,keepdims=True))
def load(f): return np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',f,'-f','f32le','-ac','1','-ar','16000','-']),np.float32)
letters=lambda L,voc:' '.join(''.join(voc[c] for c,p in zip(b,[-1,*b]) if c!=p).split()) if len(b:=L.argmax(-1)) else ''
def hearA(x): return letters(logprobs(x),{**{i:'' for i in range(50)},**VOC,1:''})
def hearB(x):
    global _b
    if not _b:
        import onnxruntime as ort; R='csukuangfj/sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-int8-2025-11-12/resolve/main/'
        t=[l.rstrip('\n').rsplit(' ',1)[0] for l in open(fetch('b_tokens.txt',R+'tokens.txt',0),encoding='utf8')]; _b=ort.InferenceSession(fetch('b.onnx',R+'model.int8.onnx',365352120)),{i:c if i else '' for i,c in enumerate(t)},np.array([i>0 and c not in ' abcčćdđefghijklmnoprsštuvzž' for i,c in enumerate(t)])
    s,voc,foreign=_b; L=s.run(None,{'x':((x-x.mean())/np.sqrt(x.var()+1e-5)).astype(np.float32)[None]})[0][0].copy(); L[:,foreign]=-99; return letters(L,voc)
def align(x,txt):   # when is every letter of txt spoken -> [[letter, start, end]] in seconds (best CTC path through the known text)
    L=logprobs(x); T=len(L); blank=np.bincount(L.argmax(-1)).argmax(); ID={c:i for i,c in VOC.items() if i!=1 and c!='?'}; low=unicodedata.normalize('NFC',txt.lower()); pos=[i for i,c in enumerate(low) if c in ID]
    S=np.full(2*len(pos)+1,blank); S[1::2]=[ID[low[i]] for i in pos]; n=len(S); assert T>=n//2; skip=np.zeros(n,bool); skip[3::2]=S[3::2]!=S[1:-2:2]
    V=np.full(n,-1e9); V[:2]=L[0,S[:2]]; back=np.zeros((T,n),int)
    for t in range(1,T):
        c=np.stack([V,np.r_[-1e9,V[:-1]],np.where(skip,np.r_[-1e9,-1e9,V[:-2]],-1e9)]); back[t]=c.argmax(0); V=c.max(0)+L[t,S]
    s=n-1 if V[-1]>V[-2] else n-2; at={}
    for t in range(T-1,-1,-1):
        if s%2: at.setdefault(s//2,[t,t])[0]=t
        s-=back[t,s]
    o=[]; k=0; end=0.
    for i,c in enumerate(txt):
        if k<len(pos) and pos[k]==i: a,b=at[k]; k+=1; o.append([c,a*.02,b*.02+.02]); end=b*.02+.02
        else: o.append([c,end,end])
    return o
clean=lambda s:' '.join(re.sub(r'[^a-zčćžšđ ]',' ',unicodedata.normalize('NFC',s.lower())).split())
def script(W): return ' '.join(l['say'] for l in json.load(open(W+'spec.json'))['lines'])
def compare(want,heard):   # wrong letters in every word of the script, and what was heard instead; č and ć count as one sound
    fold=lambda s:clean(s).replace('ć','č'); W=fold(want).split(); a=''.join(W); b=fold(heard).replace(' ',''); own=[i for i,w in enumerate(W) for _ in w]
    D=np.zeros((len(a)+1,len(b)+1),int); D[:,0]=range(len(a)+1); D[0]=range(len(b)+1)
    for i in range(1,len(a)+1):
        for j in range(1,len(b)+1): D[i,j]=min(D[i-1,j-1]+(a[i-1]!=b[j-1]),D[i-1,j]+1,D[i,j-1]+1)
    i,j=len(a),len(b); bad=[0]*len(W); got=['']*len(W)
    while i or j:
        k=own[max(0,i-1)]
        if i and j and D[i,j]==D[i-1,j-1]+(a[i-1]!=b[j-1]): bad[k]+=int(a[i-1]!=b[j-1]); got[k]=b[j-1]+got[k]; i-=1; j-=1
        elif i and D[i,j]==D[i-1,j]+1: bad[k]+=1; i-=1
        else: bad[k]+=1; got[k]=b[j-1]+got[k]; j-=1
    return bad,got
def check(x,want):   # -> share of right letters, [(word, what A heard, what B heard, wrong letters)]
    (ea,ga),(eb,gb)=compare(want,hearA(x)),compare(want,hearB(x)); e=[min(p,q) for p,q in zip(ea,eb)]; W=clean(want).split()
    return 1-sum(e)/len(''.join(W)),[(w,ga[i],gb[i],e[i]) for i,w in enumerate(W) if e[i]]
def report(x,want,what):
    s,bad=check(x,want); print(f'{what}: {s:.1%} slova točno'+(', krivo se čuje: '+', '.join(f'{w} ({a} / {b})' for w,a,b,_ in bad) if bad else '')); return s
if __name__=='__main__':
    assert compare('tvoj golub',' tvoj golob')==([0,1],['tvoj','golob']) and compare('ja idem','ja')[0]==[0,4]
    W=os.path.dirname(os.path.abspath(__file__))+f'/work/{sys.argv[1]}/'
    if len(sys.argv)>2: s=report(load(sys.argv[1]),sys.argv[2],'Izgovor')
    else: s=report(load(W+'video.mp4'),script(W),'Izgovor u gotovom videu')
    sys.exit(s<MIN)
