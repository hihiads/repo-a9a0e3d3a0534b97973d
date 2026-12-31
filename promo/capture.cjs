// node capture.cjs <slug> <name> '<steps json>' : films the live app frame by frame (30 fps, light theme) -> work/<slug>/app/<name>/0001.jpg
// A fourth argument (zet, autotrolej or hzpp) films made-up traffic from sim.cjs at noon; the video must then say SIMULIRANI PRIKAZ.
// Half a minute of real vehicle positions is recorded first and replayed on a virtual clock, so slow rendering never shows as lag.
// steps: ["goto","/path"] or ["goto","/path","3d"] ["wait",frames] ["roll",frames] ["click","exact button name"] ["clickCss","selector"] ["fill","css",n,"text"] ["type","text"]
//        ["vehicle","regex on marker title"] ["zoom",±n] ["shot"] ["text"]
//        ["hide"] leaves only the 3D map on screen, ["press","button text"] presses a button that is hidden      wait = off camera, roll = on camera
const {app}=require('./lib.cjs');const fs=require('fs');const W=ms=>new Promise(r=>setTimeout(r,ms));
const [,,slug,name,json,fake]=process.argv,dir=`${__dirname}/work/${slug}/app/${name}`,STEPS=JSON.parse(json);
(async()=>{fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});
const HOME=STEPS[0][1].startsWith('/rijeka')?'/rijeka/':'/',pack=[],URL0='https://transitly.eu/api/vehicles/'+(HOME==='/'?'zagreb':'rijeka');let api=null;
const {b,p}=await app();
// record what the app itself receives
await p.route(/\/api\/vehicles\/(zagreb|rijeka)/,async r=>{if(api)return r.fulfill({json:api()});const a=await r.fetch();const j=await a.json();pack.push([Date.now(),j]);await r.fulfill({json:j})});
const sim=fake&&await require('./sim.cjs')(fake);
if(sim)pack.push([sim.at-3000,null]);else{await p.goto('https://transitly.eu'+HOME);for(let i=0;i<6;i++){await W(5000);await p.evaluate(u=>fetch(u).then(r=>r.text()).catch(()=>{}),URL0)}}
if(!pack.length)throw Error('nema podataka o vozilima');console.log('snimki položaja',pack.length);
let v0=pack[0][0]+3000,steps=0;const now=()=>v0+steps;if(sim){await p.route('**/api/**',async r=>{const j=sim.answer(new URL(r.request().url()).pathname,steps?now():v0+Date.now()-t0);return j?r.fulfill({json:j}):r.fallback()})}else api=()=>(pack.filter(q=>q[0]<=now()-300).pop()||pack[0])[1];
const cdp=await p.context().newCDPSession(p);await p.clock.install({time:new Date(v0)});const t0=Date.now();
const step=async(ms=33)=>{await p.clock.runFor(ms);steps+=ms;await p.evaluate(d=>{const S=window.__an??=new WeakSet();for(const a of document.getAnimations()){if(!S.has(a)){S.add(a);a.pause();a.currentTime=0}const e=a.effect?.getComputedTiming().endTime??0,t=(+a.currentTime||0)+d;if(!isFinite(e))a.currentTime=t;else if(t>=e)a.finish();else a.currentTime=t}},ms)};
let f=0;const shoot=async(file,scale=3)=>{const {data}=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:93,clip:{x:0,y:0,width:430,height:932,scale}});fs.writeFileSync(file,Buffer.from(data,'base64'))};
const run=async(n,film)=>{for(let i=0;i<n;i++){await step(f%3===2?34:33);if(film)await shoot(`${dir}/${String(++f).padStart(4,'0')}.jpg`);else await W(30)}};
const tap=(l,q)=>console.log(l,'kadar',f,'sek',(f/30).toFixed(2),'tap',q?`[${((q.x+q.width/2)/430).toFixed(3)},${((q.y+q.height/2)/932).toFixed(3)}]`:'');
for(const [k,...a] of STEPS){
 if(k==='goto'){steps=0;if(a[1]==='3d')await p.addInitScript(()=>localStorage.setItem('transit-map-3d','1'));await p.goto('https://transitly.eu'+a[0]);await W(a[1]==='3d'?14000:6000);steps=await p.evaluate(()=>Date.now())-v0+2000;await p.clock.pauseAt(new Date(now()))}
 else if(k==='wait')await run(a[0],false);else if(k==='roll')await run(a[0],true);
 else if(k==='click'||k==='clickCss'){const l=k==='click'?p.getByRole('button',{name:a[0],exact:true}).first():p.locator(a[0]).nth(a[1]||0);tap(a[0],await l.boundingBox());await l.click({timeout:5000,force:true,noWaitAfter:true})}
 else if(k==='fill')await p.locator(a[0]).nth(a[1]).fill(a[2]);
 else if(k==='type')for(const c of a[0]){await p.keyboard.type(c);await run(4,true)}
 else if(k==='zoom')for(let i=0;i<Math.abs(a[0]);i++){await p.locator(a[0]>0?'.leaflet-control-zoom-in':'.leaflet-control-zoom-out').click({force:true,noWaitAfter:true});await run(20,false)}
 else if(k==='vehicle'){const m=await p.evaluate(s=>[...document.querySelectorAll('.vehicle-marker')].map((e,i)=>{const r=e.getBoundingClientRect();return{i,x:r.x,y:r.y,width:r.width,height:r.height,t:e.title}}).filter(q=>new RegExp(s).test(q.t)&&q.x>40&&q.x<350&&q.y>200&&q.y<700).sort((a,b)=>Math.hypot(a.x-200,a.y-450)-Math.hypot(b.x-200,b.y-450))[0],a[0]);if(!m)throw Error('nema vozila '+a[0]);tap(m.t,m);await p.evaluate(m=>{const o={bubbles:true,clientX:m.x+m.width/2,clientY:m.y+m.height/2};for(const t of['mousedown','mouseup','click'])document.querySelectorAll('.vehicle-marker')[m.i].dispatchEvent(new MouseEvent(t,o))},m);await W(700)}
 else if(k==='hide')await p.evaluate(c=>{const s=new CSSStyleSheet();s.replaceSync(c);document.adoptedStyleSheets=[...document.adoptedStyleSheets,s]},'body *{visibility:hidden!important}.maplibregl-canvas{visibility:visible!important}[role=region][aria-label^="3D karta"]{position:fixed!important;inset:0!important;height:100vh!important}');
 else if(k==='press')await p.evaluate(n=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===n).click(),a[0]);
 else if(k==='shot')await shoot(`${dir}-${a[0]||'shot'}.jpg`,1);
 else if(k==='text')console.log((await p.evaluate(()=>document.body.innerText.replace(/\s+/g,' '))).slice(0,900));
 else throw Error('nepoznat korak '+k)}
console.log('kadrova',f);await b.close()})().catch(e=>{console.log('GREŠKA',e.message.slice(0,500));process.exit(1)});
