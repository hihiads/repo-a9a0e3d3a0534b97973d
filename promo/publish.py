# python3 publish.py status        recent TikTok posts with views, plus what is already scheduled
# python3 publish.py post <slug>   uploads work/<slug>/video.mp4 and schedules it in the next free slot (12:30 or 18:30, Zagreb time)
# python3 publish.py post <slug> 2026-12-30T12:30     the same at a chosen time
# python3 publish.py post <slug> now                  publishes right away
# add the word instagram at the end of any of these to use the Instagram channel (a reel) instead of TikTok; only for videos the owner names
# The Buffer key is added by the network proxy, it is never in this repository.
import sys, json, os, re, base64, subprocess, datetime as dt, urllib.request, urllib.error, govor
from zoneinfo import ZoneInfo
SVC='instagram' if sys.argv[-1]=='instagram' else 'tiktok'; sys.argv=[a for a in sys.argv if a!='instagram']
Z=ZoneInfo('Europe/Zagreb'); SLOTS=[(12,30),(18,30)]; D=os.path.dirname(os.path.abspath(__file__))
def q(s,v=None):
    r=urllib.request.Request('https://api.buffer.com',json.dumps(dict(query=s,variables=v or {})).encode(),{'Content-Type':'application/json','User-Agent':'curl/8'})
    try: j=json.load(urllib.request.urlopen(r,timeout=40))
    except urllib.error.HTTPError as e: sys.exit(f'Buffer {e.code}: {e.read().decode()[:400]}')
    if j.get('errors'): sys.exit('Buffer: '+json.dumps(j['errors'])[:600])
    return j['data']
ORG=q('{account{organizations{id}}}')['account']['organizations'][0]['id']
CH=[c for c in q('query($o:OrganizationId!){channels(input:{organizationId:$o}){id name service isDisconnected isLocked}}',dict(o=ORG))['channels'] if c['service']==SVC]
if not CH or CH[0]['isDisconnected'] or CH[0]['isLocked']: sys.exit(SVC+' kanal u Bufferu nije spojen. Korisnik ga mora ponovno spojiti na buffer.com.')
CH=CH[0]['id']
def posts(n=30,**f): return [e['node'] for e in q('query($i:PostsInput!,$n:Int){posts(first:$n,input:$i){edges{node{id status dueAt text externalLink error{message} metrics{type value}}}}}',dict(n=n,i=dict(organizationId=ORG,filter=dict(channelIds=[CH],**f),sort=[dict(field='dueAt',direction='desc')])))['posts']['edges']]
when=lambda s:dt.datetime.fromisoformat(s.replace('Z','+00:00')).astimezone(Z)
if sys.argv[1]=='status':
    for p in posts():
        m={x['type']:x['value'] for x in p['metrics'] or []}; print(p['status'],when(p['dueAt']).strftime('%d.%m. %H:%M') if p['dueAt'] else '-','pregleda',m.get('views','?'),'lajkova',m.get('reactions','?'),'|',(p['text'] or '').replace('\n',' ')[:150],'| GREŠKA '+p['error']['message'] if p['error'] else p['externalLink'] or '')
    sys.exit()
slug=sys.argv[2]; W=f'{D}/work/{slug}/'; spec=json.load(open(W+'spec.json')); text=spec['caption'].strip(); tags=re.findall(r'#\w+',text)
assert len(tags)==5,('mora biti točno 5 hashtagova',tags); assert len(text)<=2200,('opis je predug',len(text))
i=json.loads(subprocess.check_output(['ffprobe','-v','error','-print_format','json','-show_entries','format=duration:stream=codec_type,width,height',W+'video.mp4'])); v=[s for s in i['streams'] if s['codec_type']=='video'][0]
assert float(i['format']['duration'])<=20.05 and (v['width'],v['height'])==(1080,1920) and len(i['streams'])==2,i
if govor.report(govor.load(W+'video.mp4'),govor.script(W),'Izgovor u gotovom videu')<govor.MIN: sys.exit('Izgovor nije barem 97 % točan, video se ne objavljuje.')
busy=[(when(p['dueAt']),p) for p in posts(status=['scheduled','sending','sent','needs_approval']) if p['dueAt']]
if any(p['text'].strip()==text for _,p in busy): sys.exit('Ovaj opis je već objavljen ili zakazan, ne šaljem ga dvaput.')
free=lambda t:not any(abs((b-t).total_seconds())<1800 for b,_ in busy); now=dt.datetime.now(Z)
NOW=sys.argv[3:]==['now']
if NOW: due=now+dt.timedelta(minutes=1)
elif len(sys.argv)>3: due=dt.datetime.fromisoformat(sys.argv[3]).replace(tzinfo=Z)
else: due=next(t for d in range(8) for h,m in SLOTS for t in [(now+dt.timedelta(days=d)).replace(hour=h,minute=m,second=0,microsecond=0)] if t>now+dt.timedelta(minutes=10) and free(t))
assert due>now,'vrijeme je već prošlo'
b=lambda s:base64.b64encode(s.encode()).decode(); n=os.path.getsize(W+'video.mp4')
r=urllib.request.Request('https://uploads.buffer.com/uploads',open(W+'video.mp4','rb').read(),{'Tus-Resumable':'1.0.0','Upload-Length':str(n),'Upload-Metadata':f'filename {b(slug+".mp4")},organizationId {b(ORG)}','Content-Type':'application/offset+octet-stream','User-Agent':'curl/8'})
try: a=json.load(urllib.request.urlopen(r,timeout=170))
except urllib.error.HTTPError as e: sys.exit(f'Upload {e.code}: {e.read().decode()[:400]}')
R='__typename ...on PostActionSuccess{post{id status dueAt}} ...on InvalidInputError{message} ...on LimitReachedError{message} ...on UnexpectedError{message} ...on RestProxyError{message} ...on UnauthorizedError{message} ...on NotFoundError{message}'
# the voice is synthetic and the video promotes the owner's own app, so both TikTok labels are switched on
o=q('mutation($i:CreatePostInput!){createPost(input:$i){'+R+'}}',dict(i=dict(channelId=CH,text=text,**(dict(mode='shareNow') if NOW else dict(mode='customScheduled',dueAt=due.astimezone(dt.timezone.utc).isoformat().replace('+00:00','Z'))),schedulingType='automatic',needsApproval=False,aiAssisted=True,assets=[dict(video=dict(id=a['id'],metadata=dict(thumbnailOffset=int(spec.get('cover',1)*1000))))],metadata=dict(instagram=dict(type='reel',shouldShareToFeed=True,isAiGenerated=True)) if SVC=='instagram' else dict(tiktok=dict(isAiGenerated=True,isBrandOrganic=True)))))['createPost']
if 'post' not in o: sys.exit(f'Buffer nije prihvatio objavu: {o}')
print('ŠALJE SE ODMAH' if NOW else 'ZAKAZANO',due.strftime('%d.%m.%Y. u %H:%M'),o['post'])
