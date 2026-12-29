// node render.js <slug>                    all frames -> work/<slug>/frames, 4 browsers side by side
// node render.js <slug> stills 0.5,3,7.2   a contact sheet for checking -> work/<slug>/stills.jpg
import {createRequire} from 'node:module';import fs from 'node:fs';import {execFileSync} from 'node:child_process';
const {stage}=createRequire(import.meta.url)('./lib.cjs'),[,,slug,mode,times]=process.argv,dir=new URL(`work/${slug}/`,import.meta.url).pathname,{dur}=JSON.parse(fs.readFileSync(dir+'data.json','utf8'));
const out=dir+(mode==='stills'?'stills/':'frames/');fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
const T=mode==='stills'?times.split(',').map(Number):Array.from({length:Math.round(dur*30)},(_,i)=>i/30),JOBS=mode==='stills'?1:4;
await Promise.all(Array.from({length:JOBS},async(_,j)=>{const {b,p}=await stage(slug);for(let i=Math.floor(j*T.length/JOBS);i<Math.floor((j+1)*T.length/JOBS);i++){await p.evaluate(t=>window.setTime(t),T[i]);await p.screenshot({path:out+String(i+1).padStart(5,'0')+'.jpg',type:'jpeg',quality:95})}await b.close()}));
if(mode==='stills'){const c=Math.min(4,T.length);execFileSync('ffmpeg',['-y','-v','error','-i',out+'%05d.jpg','-vf',`scale=480:-1,tile=${c}x${Math.ceil(T.length/c)}`,'-frames:v','1',dir+'stills.jpg'])}
console.log('kadrova',fs.readdirSync(out).length,'od',T.length);
