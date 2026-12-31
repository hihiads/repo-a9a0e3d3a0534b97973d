# python3 build.py <slug> : spec.json -> voices (the free ones of glas.py, or ElevenLabs with "tts":"11"; cached), data.json for the scene, mix.wav, and checks
import sys, json, re, subprocess, base64, hashlib, os, time, urllib.request, urllib.error, wave
import numpy as np
from scipy.signal import lfilter
import sound as S, govor
from sound import SR, filt, norm
D=os.path.dirname(os.path.abspath(__file__)); slug=sys.argv[1]; W=f'{D}/work/{slug}/'; spec=json.load(open(W+'spec.json')); DUR=spec['dur']; N=int(SR*DUR); EV=spec['ev']; os.makedirs(W+'vo',exist_ok=True)
VOICE=dict(narator='onwK4e9ZLuTAKqWW03F9',decko='N2lVS1w4EtoT3dr4eOWO',cura='EXAVITQu4vr4xnSDxMaL',baka='pFZP5JQG7iQjIQuC4Bku')   # the clearest Croatian of 15 stock voices, measured with govor.py
assert 5<=DUR<=20, 'video smije trajati najviše 20 s'
def at(x):   # 3.2, "phone" or "phone-0.05"
    if not isinstance(x,str): return x
    m=re.fullmatch(r'([a-z_]\w*)([+-][\d.]+)?',x); return EV[m[1]]+float(m[2] or 0)
# ---- voices: one request per voice, all its lines together (very short texts sound odd on their own)
def take(voice,txt,n):
    f=W+'vo/'+hashlib.sha1((VOICE[voice]+txt+str(n)).encode()).hexdigest()[:12]
    if not os.path.exists(f+'.json'):
        body=json.dumps(dict(text=txt.replace('c','ts'),model_id='eleven_v3',language_code='hr',seed=n,voice_settings=dict(stability=.5))).encode()   # the voice reads a plain c as k
        for k in range(3):
            try:
                r=json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.elevenlabs.io/v1/text-to-speech/{VOICE[voice]}/with-timestamps?output_format=mp3_44100_128',body,{'Content-Type':'application/json','User-Agent':'curl/8','xi-api-key':'proxy-injected'}),timeout=90)); break
            except urllib.error.HTTPError as e:
                msg=e.read().decode()[:400]
                if e.code not in(429,500,502,503) or k==2: sys.exit(f'ElevenLabs {e.code}: {msg}')
                time.sleep(8*(k+1))
        a=r['alignment']; C,s,e=a['characters'],a['character_start_times_seconds'],a['character_end_times_seconds']; o=[]; k=0
        for ch in txt:
            q=2 if ch=='c' else 1; assert ''.join(C[k:k+q])==('ts' if ch=='c' else ch),(k,ch,C[k:k+q]); o.append([ch,s[k],e[k+q-1]]); k+=q
        open(f+'.mp3','wb').write(base64.b64decode(r['audio_base64'])); json.dump(o,open(f+'.json','w'),ensure_ascii=False)
    return f
def speak(voice,says):   # listen to every take and record again, three times at most, until each word is heard as written
    txt='\n\n'.join(says); best=None
    for n in range(1,4):
        f=take(voice,txt,n); s,wrong=govor.check(govor.load(f+'.mp3'),txt); print(f'{voice}, snimka {n}: {s:.1%}',' '.join(f'{w}→{a}/{b}' for w,a,b,_ in wrong))
        if best is None or s>best[0]: best=(s,f,wrong)
        if not wrong: break
    s,f,wrong=best
    if wrong: MISS.append(f'IZGOVOR: {voice} ne izgovara čisto: '+', '.join(w for w,*_ in wrong)+'. Zamijeni te riječi drugima.')
    al=json.load(open(f+'.json')); x=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',f+'.mp3','-f','f32le','-ac','1','-ar',str(SR),'-']),np.float32); out=[]; k=0; env=np.sqrt(np.convolve(x**2,np.ones(441)/441,'same')); thr=env.max()*.03
    for i,t in enumerate(says):
        cs=al[k:k+len(t)]; prev=al[k-1][1] if i else 0; k+=len(t)+2; nxt=al[k][1] if k<len(al) else len(x)/SR
        a=int(max(prev,cs[0][1]-.12)*SR); b=int(min(nxt,cs[-1][2]+.45)*SR); q=np.flatnonzero(env[a:b]>thr); a,b=a+max(0,q[0]-int(.03*SR)),a+min(b-a,q[-1]+int(.08*SR)); y=x[a:b].copy(); n=int(.012*SR); y[:n]*=np.linspace(0,1,n); y[-n:]*=np.linspace(1,0,n); out.append((y,[[c,s0-a/SR,e0-a/SR] for c,s0,e0 in cs]))
    return out
def speak_free(voice,says):   # the same with the free local voices of glas.py: every line on its own, five takes at most
    import glas; out=[]
    for t in says:
        best=None
        for n in range(1,6):
            f=W+'vo/'+hashlib.sha1(f'st{glas.CAST[voice]}{t}{n}'.encode()).hexdigest()[:12]+'.wav'
            if not os.path.exists(f): glas.record(voice,t,n,f)
            s,wrong=govor.check(govor.load(f),t)
            if best is None or s>best[0]: best=(s,f,wrong)
            if not wrong: break
        s,f,wrong=best; print(f'{voice}, „{t}”, snimka {n}: {s:.1%}',' '.join(f'{w}→{a}/{b}' for w,a,b,_ in wrong))
        if wrong: MISS.append(f'IZGOVOR: {voice} ne izgovara čisto: '+', '.join(w for w,*_ in wrong)+'. Zamijeni te riječi drugima.')
        cs=govor.align(govor.load(f),t); x=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',f,'-f','f32le','-ac','1','-ar',str(SR),'-']),np.float32)
        env=np.sqrt(np.convolve(x**2,np.ones(441)/441,'same')); q=np.flatnonzero(env>env.max()*.03); a,b=max(0,q[0]-int(.03*SR)),q[-1]+int(.08*SR); y=x[a:b].copy(); m=int(.012*SR); y[:m]*=np.linspace(0,1,m); y[-m:]*=np.linspace(1,0,m)
        out.append((y,[[c,max(0,s0-a/SR),max(0,e0-a/SR)] for c,s0,e0 in cs]))
    return out
def words(cs):
    o=[]; cur=None
    for c,a,b in cs:
        if c.isspace(): cur=None
        elif cur is None: cur=[c,a,b]; o.append(cur)
        else: cur[0]+=c; cur[2]=b
    return o
L=spec['lines']; got={}; MISS=[]
for v in dict.fromkeys(l['voice'] for l in L):
    idx=[i for i,l in enumerate(L) if l['voice']==v]; got.update(zip(idx,(speak if spec.get('tts')=='11' else speak_free)(v,[L[i]['say'] for i in idx])))
lines=[]; vo=np.zeros(N+SR*4); bad=len(MISS); print(*MISS,sep='\n')
for i,l in enumerate(L):
    y,cs=got[i]; t=at(l['t']); room=(at(L[i+1]['t']) if i+1<len(L) else DUR-.25)-t-.04; k=1.0
    if len(y)/SR>room:   # say it slightly faster rather than run into the next line
        k=len(y)/SR/room
        if k>1.18: bad+=1; print(f'PREDUGO: red {i} „{l["say"]}” traje {len(y)/SR:.2f} s, mjesta ima {room:.2f} s'); k=1.18
        raw=y.astype(np.float32).tobytes(); y=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-af',f'atempo={k:.4f}','-f','f32le','-'],input=raw,capture_output=True,check=True).stdout,np.float32)
    end=t+len(y)/SR; ws=[[w,round(min(max(t,t+a/k),end),3),round(min(t+b/k,end),3)] for w,a,b in words(cs)]   # the service counts the silence around a line into its first and last word
    if 'show' in l: w2=l['show'].split(); assert len(w2)==len(ws),('show mora imati isti broj riječi kao say',l); ws=[[a,b[1],b[2]] for a,b in zip(w2,ws)]
    # is every c a hiss and not a k: strongest 25 ms above 4 kHz in the letter against the rest of the line
    hs=np.sqrt(np.convolve(filt(y,4000,11000)**2,np.ones(1102)/1102,'same')); rm=np.sqrt(np.convolve(y**2,np.ones(1102)/1102,'same')).max()
    for c,a,b in cs:
        if c.lower()=='c':
            q=hs[max(0,int((a/k-.05)*SR)):int((b/k+.06)*SR)].max()/rm; print(f'  c u redu {i}: šum {q:.2f}'+('' if q>.06 else '  <-- PROVJERI, možda zvuči kao k'))
    assert np.abs(y).max()<1.5; n=int(.035*SR); z=np.sort(np.sqrt(np.convolve(y**2,np.ones(4410)/4410,'same')))[-min(len(y),int(.35*SR))]; y=y/z*.17; vo[int(t*SR):int(t*SR)+len(y)]+=y
    e=[float(np.sqrt(np.mean(y[j:j+SR//30]**2))) for j in range(0,len(y),SR//30)]; m=max(e); lines.append(dict(t=t,dur=round(len(y)/SR,3),words=ws,env=[round(min(1,x/m*1.25) if x/m>.06 else 0,3) for x in e],**{q:l[q] for q in('col','top','max') if q in l})); print(f'red {i} {t:.2f}–{t+len(y)/SR:.2f}  {l["say"]}')
clips=[dict(c,t0=at(c['t0']),dir=f'{slug}/app/{c["dir"]}') for c in spec.get('clips',[])]
for c in clips: assert os.path.exists(f'{D}/work/{c["dir"]}/{c.get("from",0)+c["n"]:04d}.jpg'),('nedostaju kadrovi',c)
json.dump(dict(dur=DUR,lines=lines,ev=EV,clips=clips),open(W+'data.json','w'),ensure_ascii=False)
# ---- mix
m=S.Mix(DUR); P=lambda t,x,g=1.0,pan=0.0:m.put(at(t),x,g,pan)
def phone(t): t=at(t); P(t-.03,S.whoosh(.25),.35); P(t+.25,S.pop(620),.3)
def brand(t): t=at(t); P(t,S.pop(380),.4); P(t+.06,S.notif(),.3)
def walk(a,b,gap=.2,g=.2,pan=0.0):
    a,b=at(a),at(b)
    for i,q in enumerate(np.arange(a,b,gap)): P(q,S.step(1+.12*(i%2)),g,pan)
def arrive(a,b): a,b=at(a),at(b); P(a,S.tram_run(b-a),.6,.35); P(b-.45,S.squeal(.5),.13,.3); P(b-.3,S.bell(),.2,.3)
for s in spec['sfx']:   # [time, name, gain, pan, args] or ["@walk"|"@arrive"|"@phone"|"@brand", args...]
    if str(s[0]).startswith('@'): dict(phone=phone,brand=brand,walk=walk,arrive=arrive)[s[0][1:]](*s[1:]); continue
    P(s[0],getattr(S,s[1])(*(s[4] if len(s)>4 else [])),s[2],s[3] if len(s)>3 else 0)
M=spec['music']; mus=S.music(dict(bpm=M['bpm'],feel=M.get('feel','p'),ch=[S.CH[c] for c in M['ch']],mel=S.MEL[M.get('mel',2)],mar=M.get('mar')),[(at(a),b) for a,b in M['gain']]+[(DUR-.7,M['gain'][-1][1]),(DUR,0)],DUR)
ev=lfilter([.0009],[1,-.9991],np.abs(vo)); d=np.clip(ev/.06,0,1)[:,None]; rest=mus*.36*(1-.62*d)+m.b*.42*(1-.35*d); out=np.stack([vo,vo],1)+rest
vb,rb=filt(vo,300,4000),filt(rest.mean(1),300,4000)
for i,l in enumerate(lines):
    q=slice(int(l['t']*SR),int((l['t']+l['dur'])*SR)); db=20*np.log10(np.sqrt(np.mean(vb[q]**2))/np.sqrt(np.mean(rb[q]**2)+1e-12))
    if db<8: bad+=1; print(f'TIHO: red {i} je samo {db:.1f} dB iznad podloge (treba barem 8)')
out=np.tanh(out[:N]*1.15)/1.15*np.minimum(1,(DUR-np.arange(N)/SR)/.12)[:,None]
with wave.open(W+'raw.wav','wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(out*.8,-1,1)*32767).astype('<i2').tobytes())
r=subprocess.run(['ffmpeg','-hide_banner','-i',W+'raw.wav','-af','loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json','-f','null','-'],capture_output=True,text=True).stderr; j=json.loads(r[r.rindex('{'):r.rindex('}')+1])
subprocess.run(['ffmpeg','-y','-v','error','-i',W+'raw.wav','-af',f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=false,aresample=44100,alimiter=limit=0.8:level=false",'-t',str(DUR),W+'mix.wav'],check=True)
if govor.report(govor.load(W+'mix.wav'),govor.script(W),'Izgovor uz glazbu')<govor.MIN: bad+=1; print('NERAZUMLJIVO uz glazbu: stišaj glazbu i zvukove ispod tih riječi')
if bad: os.replace(W+'mix.wav',W+'mix-lose.wav')   # so finish.sh cannot make a video from it
print('ZVUK OK' if not bad else f'ZVUK: {bad} problema, popravi spec.json'); sys.exit(bool(bad))
