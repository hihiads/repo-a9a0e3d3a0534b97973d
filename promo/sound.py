# every sound effect and the backing groove, synthesized here so nothing needs a licence
import numpy as np
from scipy.signal import lfilter, butter, sosfilt
SR=44100; R=np.random.default_rng(5)
tt=lambda d:np.arange(int(d*SR))/SR
def filt(x,lo=None,hi=None,o=2):
    if lo and hi: return sosfilt(butter(o,[lo,hi],'band',fs=SR,output='sos'),x)
    return sosfilt(butter(o,lo,'high',fs=SR,output='sos'),x) if lo else sosfilt(butter(o,hi,'low',fs=SR,output='sos'),x)
norm=lambda x:x/(np.abs(x).max()+1e-9)
noise=lambda d:R.standard_normal(int(d*SR))
def sweep(d,f0,f1,shape=2.0,q=.35):   # band-passed noise whose centre glides
    n=noise(d); o=np.zeros_like(n); K=16; L=len(n)
    for k in range(K):
        f=f0*(f1/f0)**((k+.5)/K); b=filt(n,max(40,f*(1-q)),min(20000,f*(1+q))); c=(k+.5)/K*L; w=np.clip(1-np.abs(np.arange(L)-c)/(L/K),0,1); o+=norm(b)*w
    return norm(o*np.sin(np.linspace(0,np.pi,L))**shape)
def pluck(f,d=.5,br=.5):
    P=int(SR/f); x=np.zeros(int(d*SR)); b=lfilter([1-br],[1,-br],R.uniform(-1,1,P)); x[:P]=b-b.mean(); a=np.zeros(P+2); a[0]=1; a[P]=-.4975; a[P+1]=-.4975; y=lfilter([1],a,x); return norm(y)*np.exp(-tt(d)*3.2)
def marimba(f,d=.45): t=tt(d); return (np.sin(2*np.pi*f*t)+.35*np.sin(2*np.pi*f*3.93*t)*np.exp(-t*28))*np.exp(-t*9)*np.minimum(1,t/.002)
def bass(f,d=.4): t=tt(d); return np.tanh(1.6*(np.sin(2*np.pi*f*t)+.45*np.sin(4*np.pi*f*t)))*np.exp(-t*5)*np.minimum(1,t/.004)
def kick(): t=tt(.28); return np.sin(2*np.pi*np.cumsum(48+130*np.exp(-t*34))/SR)*np.exp(-t*13)
def snap(): t=tt(.16); return norm(filt(noise(.16),1200,5200))*np.exp(-t*38)
def hat(): t=tt(.06); return norm(filt(noise(.06),7500))*np.exp(-t*85)
def e808(f,d=1.0): t=tt(d); return np.tanh(2.2*np.sin(2*np.pi*np.cumsum(f*(1+1.6*np.exp(-t*40)))/SR))*np.exp(-t*2.6)
def pad(fs,d): t=tt(d); x=sum(np.sin(2*np.pi*f*(1+.0012*k)*t+k)+.3*np.sin(4*np.pi*f*t) for f in fs for k in(-1,1)); return norm(x)*np.minimum(1,t/.5)*np.minimum(1,(d-t)/.5)
hz=lambda m:440*2**((m-69)/12)
class Mix:
    def __init__(s,dur): s.b=np.zeros((int(SR*(dur+4)),2))
    def put(s,t,x,g=1.0,pan=0.0):
        a=int(t*SR)
        if a<0: x=x[-a:]; a=0
        if a>=len(s.b): return
        x=x[:len(s.b)-a]; s.b[a:a+len(x),0]+=x*g*np.sqrt((1-pan)/2)*1.414; s.b[a:a+len(x),1]+=x*g*np.sqrt((1+pan)/2)*1.414
# ---- effects
def whoosh(d=.35,up=True): return sweep(d,350,4200) if up else sweep(d,4200,350)
def pop(f=520): t=tt(.11); return np.sin(2*np.pi*np.cumsum(f*(1+1.1*np.exp(-t*60)))/SR)*np.exp(-t*34)
def ding(f=1318,d=1.1): t=tt(d); return sum(a*np.sin(2*np.pi*f*r*t)*np.exp(-t*k) for r,a,k in[(1,1,4.2),(2.01,.45,6),(3.02,.2,9)])
def notif(): x=np.zeros(int(1.2*SR)); a=ding(1318.5,.9); b=ding(1975.5,1.0); x[:len(a)]+=a; o=int(.11*SR); x[o:o+len(b)]+=b; return x
def bell(): t=tt(.9); return norm(sum(a*np.sin(2*np.pi*f*t)*np.exp(-t*k) for f,a,k in[(1180,1,5),(1770,.6,7),(2830,.5,9),(3960,.3,14)]))      # tram gong
def tram_run(d,arrive=True):
    t=tt(d); u=t/d; v=(1-u)**.8 if arrive else u**.7; f=95+330*v; m=np.sin(2*np.pi*np.cumsum(f)/SR)+.5*np.sin(2*np.pi*np.cumsum(f*2.01)/SR)+.25*np.sin(2*np.pi*np.cumsum(f*3.02)/SR); r=norm(filt(noise(d),45,240)); c=np.zeros(len(t)); p=0.0
    for k in np.cumsum(.11/np.maximum(.16,v[::int(.05*SR)]))[:120]:
        i=int(k*SR)
        if i<len(t)-900: c[i:i+900]+=np.exp(-np.arange(900)/140)*np.sin(np.arange(900)*.07)
    e=(np.minimum(1,u*2.2) if arrive else np.minimum(1,(1-u)*1.6)*np.minimum(1,u*8)); return norm(.28*m*v+.75*r*(.35+v)+.55*c*v)*e
def squeal(d=.6): t=tt(d); return norm(np.sin(2*np.pi*np.cumsum(2300+120*np.sin(2*np.pi*7*t))/SR)+.6*norm(filt(noise(d),2000,3200)))*np.sin(np.pi*t/d)**1.5
def doors(): 
    x=np.zeros(int(1.1*SR))
    for k in range(3): t=tt(.08); a=int(k*.13*SR); x[a:a+len(t)]+=.5*np.sin(2*np.pi*1150*t)*np.sin(np.pi*t/.08)
    h=norm(filt(noise(.55),2500))*np.exp(-tt(.55)*6); a=int(.38*SR); x[a:a+len(h)]+=.7*h; return x
def bus_pass(d,peak):
    t=tt(d); k=(t-peak)*3.2; e=1/(1+k*k); f=np.where(t<peak,92,78)*(1+.02*np.sin(t*9)); s=2*((np.cumsum(f)/SR)%1)-1; s2=2*((np.cumsum(f*1.505)/SR)%1)-1; return norm(filt(s+.6*s2,hi=900)+1.1*norm(filt(noise(d),60,700))*.6)*e
def horn(): t=tt(.5); x=sum(np.sign(np.sin(2*np.pi*f*t))for f in(370,466)); return norm(filt(x,200,2600))*np.minimum(1,t/.02)*np.minimum(1,(.5-t)/.05)
def splash_():
    d=1.5; t=tt(d); x=norm(filt(noise(d),hi=5200))*np.exp(-t*4.2)*np.minimum(1,t/.012)+.7*norm(filt(noise(d),250,1200))*np.exp(-t*6)
    for _ in range(26): a=int((.25+R.random()*.95)*SR); q=drip(700+R.random()*1300)*.22; x[a:a+len(q)]+=q[:len(x)-a]
    return norm(x)
def drip(f=900): t=tt(.09); return np.sin(2*np.pi*np.cumsum(f*(1+t*9))/SR)*np.exp(-t*42)
def step(h=1.0): t=tt(.07); return (np.sin(2*np.pi*115*h*t)*np.exp(-t*70)+.45*norm(filt(noise(.07),900,4200))*np.exp(-t*110))
def coo():
    x=[]
    for d,f0,f1 in[(.16,390,430),(.34,455,395),(.05,0,0),(.24,430,370)]:
        t=tt(d); f=np.linspace(f0,f1,len(t)); x.append(np.sin(2*np.pi*np.cumsum(f)/SR)*(.62+.38*np.sin(2*np.pi*27*t))*np.sin(np.pi*np.clip(t/d,0,1))**.6 if f0 else np.zeros(len(t)))
    return np.concatenate(x)
def gull(n=3):   # seagull laughing: falling, nasal cries
    x=[]
    for k in range(n): t=tt(.24); f=np.cumsum(1050+650*np.sin(np.pi*(t/.24)**.6)-120*k)/SR; x+=[(np.sin(2*np.pi*f)+.5*np.sin(4*np.pi*f)+.25*np.sin(6*np.pi*f))*(.7+.3*np.sin(2*np.pi*70*t))*np.sin(np.pi*t/.24)**.7,np.zeros(int(.05*SR))]
    return norm(np.concatenate(x))
def flaps(d=1.2,r=11): t=tt(d); return norm(filt(noise(d),300,2600))*np.maximum(0,np.sin(2*np.pi*r*t))**2.4*np.exp(-t*1.7)
def flap1(): t=tt(.22); return norm(filt(noise(.22),180,1700))*np.sin(np.pi*t/.22)**2
def crick(d=1.2):
    x=np.zeros(int(d*SR))
    for a in np.arange(0,d-.25,.42):
        for j in range(3): t=tt(.045); i=int((a+j*.065)*SR); x[i:i+len(t)]+=np.sin(2*np.pi*4300*t)*np.sin(np.pi*t/.045)**2
    return x
def boom(): t=tt(1.5); return np.tanh(2.4*np.sin(2*np.pi*np.cumsum(44+70*np.exp(-t*18))/SR))*np.exp(-t*2.6)
def scratch(): return np.concatenate([sweep(.09,500,3200,1),sweep(.13,3600,400,1)])
def womp():
    x=np.zeros(int(1.7*SR))
    for k,(f,d) in enumerate([(233,.3),(220,.3),(208,.3),(185,.75)]): t=tt(d); q=np.cumsum(f*(1+.022*np.sin(2*np.pi*6*t)*(k==3)))/SR; w=filt(2*(q%1)-1,hi=1100)*np.minimum(1,t/.03)*np.minimum(1,(d-t)/.08); a=int(k*.31*SR); x[a:a+len(w)]+=w
    return norm(x)
def snore():
    t=tt(1.3); return norm(filt(noise(1.3),90,520))*(.55+.45*np.sign(np.sin(2*np.pi*26*t)))*np.sin(np.pi*np.clip(t/.85,0,1))**1.3
def sparkle():
    x=np.zeros(int(1.3*SR))
    for i,m in enumerate([84,88,91,96,100]): q=ding(hz(m),.6)*.5; a=int(i*.055*SR); x[a:a+len(q)]+=q[:len(x)-a]
    return x
def tick(h=1): t=tt(.03); return np.sin(2*np.pi*2100*h*t)*np.exp(-t*190)
def rubber(): t=tt(.35); return np.sin(2*np.pi*np.cumsum(520+260*np.sin(2*np.pi*3.1*t)+90*np.sin(2*np.pi*31*t))/SR)*np.sin(np.pi*t/.35)
def crowd(d=1.3): t=tt(d); f=[norm(filt(noise(d),a,a*1.35)) for a in(420,760,1150,2400)]; return norm(sum(w*x for w,x in zip((1,.9,.6,.25),f)))*np.minimum(1,t/.12)*np.exp(-np.maximum(0,t-.5)*3.4)*(1+.25*np.sin(2*np.pi*5.5*t))
def slide_up(): t=tt(.42); return np.sin(2*np.pi*np.cumsum(420+900*(t/.42)**1.6)/SR)*np.sin(np.pi*t/.42)
def gong():      # station chime: three falling bells
    x=np.zeros(int(1.6*SR))
    for i,m in enumerate([79,76,72]): q=ding(hz(m),1.1); a=int(i*.2*SR); x[a:a+len(q)]+=q[:len(x)-a]
    return norm(x)
def train_horn(): t=tt(.75); x=sum(filt(2*((f*t)%1)-1,hi=1500) for f in(311,392)); return norm(x)*np.minimum(1,t/.05)*np.minimum(1,(.75-t)/.18)
def crunch(): 
    x=np.zeros(int(.2*SR))
    for _ in range(9): a=int(R.random()*.13*SR); q=norm(filt(noise(.03),1500,6500))*np.exp(-tt(.03)*130); x[a:a+len(q)]+=q*R.uniform(.4,1)
    return norm(x)
def buzz(): t=tt(.55); x=np.sign(np.sin(2*np.pi*138*t))+np.sign(np.sin(2*np.pi*184*t)); return norm(filt(x,90,1800))*np.minimum(1,t/.01)*np.minimum(1,(.55-t)/.06)
def clap(d=1.8):
    x=np.zeros(int((d+.1)*SR))
    for _ in range(int(d*85)): a=int(R.random()*d*SR); q=norm(filt(noise(.03),900+R.random()*500,4200))*np.exp(-tt(.03)*120); x[a:a+len(q)]+=q*R.uniform(.3,1)
    return norm(x)*np.minimum(1,np.arange(len(x))/(.12*SR))*np.minimum(1,(len(x)-np.arange(len(x)))/(.7*SR))
def engine_(d,up=True): t=tt(d); f=60+(150*(t/d)**.7 if up else 4*np.sin(2*np.pi*3*t)); q=np.cumsum(f)/SR; return norm(filt(2*(q%1)-1+.5*(2*((q*1.5)%1)-1),50,900))*np.minimum(1,t/.05)*np.minimum(1,(d-t)/.12)
def wind(d): t=tt(d); return norm(filt(noise(d),260,900))*(.6+.4*np.sin(2*np.pi*.55*t))*np.sin(np.pi*t/d)**.5
# ---- music: light pizzicato groove; feel 'p' = bouncy, 'doc' = slow pads
def music(cfg,gain,dur):
    m=Mix(dur); bt=60/cfg['bpm']; n=int(dur/bt)+2
    for b in range(n):
        ch=cfg['ch'][(b//4)%len(cfg['ch'])]; t0=b*bt; root=ch[0]
        if cfg['feel']=='doc':
            if b%4==0: m.put(t0,pad([hz(x) for x in ch],bt*4+.5),.16)
            for k in range(2): m.put(t0+k*bt/2,pluck(hz(ch[(b*2+k)%len(ch)]+12),.9,.72),.22,.35*(-1)**k)
            continue
        m.put(t0,bass(hz(root-24 if b%2==0 else root-17)),.34)
        pat=cfg['mel'][b%len(cfg['mel'])]
        for k,x in enumerate(pat):
            if x is None: continue
            nt=ch[x%len(ch)]+12*(x//len(ch)); tm=t0+k*bt/len(pat)+(bt*.06 if k%2 else 0); m.put(tm,pluck(hz(nt),.42,.45),.36,-.25+.5*(k%2)); 
            if cfg.get('mar'): m.put(tm,marimba(hz(nt+12)),.10,.3)
        m.put(t0+bt/2,pluck(hz(ch[1]),.2,.3),.13,.4); m.put(t0+bt/2,pluck(hz(ch[2]),.2,.3),.13,.4)
        if b%2==0: m.put(t0,kick(),.42)
        else: m.put(t0,snap(),.22)
        m.put(t0+bt/2,hat(),.09,.2); m.put(t0,hat(),.05,-.2)
    e=np.interp(np.arange(len(m.b))/SR,[g[0] for g in gain],[g[1] for g in gain]); return m.b*e[:,None]
CH=dict(Am=[57,60,64],Dm=[62,65,69],E7=[56,59,64],C=[60,64,67],F=[60,65,69],G=[59,62,67])
MEL={1:[[0,None,1,2],[3,None,2,None],[1,2,1,None],[0,None,None,2]],2:[[0,2],[3,2],[4,3],[2,None]],3:[[0,None],[1,2],[3,None],[2,1]]}
