// Toon engine for the Transitly shorts: stickmen with animated faces, pigeons, ZET-style vehicles, a Zagreb street.
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
export {THREE};
// this video: data.json written by build.py
export const DATA=await (await fetch(`/work/${new URLSearchParams(location.search).get('v')}/data.json`)).json(),DUR=DATA.dur;
export const W=1080,H=1920,PI=Math.PI;
export const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),lerp=(a,b,t)=>a+(b-a)*t;
export const eo=x=>1-Math.pow(1-cl(x),3),ei=x=>Math.pow(cl(x),3),eio=x=>{x=cl(x);return x*x*(3-2*x)};
export const eb=x=>{x=cl(x);const c=1.9;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2)};
export const seg=(t,a,b)=>cl((t-a)/(b-a));           // 0..1 progress between two times
export const on=(t,a,b)=>t>=a&&t<b;
export function rnd(s){s=(s*48271+11)%2147483647||7;return()=>{s=(s*16807)%2147483647;return (s-1)/2147483646}}
export const INK=0x17171d;

// ---------------------------------------------------------------- renderer
export const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(1);renderer.setSize(W,H);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.autoClear=false;
export const scene=new THREE.Scene();
export const camera=new THREE.PerspectiveCamera(42,W/H,.1,400);scene.add(camera);
const grad=(()=>{const t=new THREE.DataTexture(new Uint8Array([120,120,205,255]),4,1,THREE.RedFormat);t.minFilter=t.magFilter=THREE.NearestFilter;t.needsUpdate=true;return t})();
export const toon=(color,o={})=>new THREE.MeshToonMaterial({color,gradientMap:grad,...o});
export const flat=(color,o={})=>new THREE.MeshBasicMaterial({color,...o});
const outMats={};
export function outMat(px=5,color=INK){const k=px+'_'+color;return outMats[k]??=new THREE.ShaderMaterial({side:THREE.BackSide,uniforms:{px:{value:px},col:{value:new THREE.Color(color)}},
  vertexShader:`uniform float px;void main(){vec4 c=projectionMatrix*modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);
   vec2 d=(projectionMatrix*vec4(n,0.)).xy*vec2(540.,960.);float l=length(d);if(l>1e-5)d/=l;float k=clamp(11./c.w,.22,1.3);c.xy+=d*px*k/vec2(540.,960.)*c.w;c.z+=.00025*c.w;gl_Position=c;}`,
  fragmentShader:`uniform vec3 col;void main(){gl_FragColor=vec4(col,1.);
   #include <colorspace_fragment>
  }`})}
export function ink(m,px=5){const o=new THREE.Mesh(m.geometry,outMat(px));o.userData.outline=true;m.add(o);return m}
export function mesh(geo,mat,{x=0,y=0,z=0,o=0,cast=true,recv=true}={}){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=recv;if(o)ink(m,o);return m}
export const G=(...c)=>{const g=new THREE.Group();c.forEach(x=>g.add(x));return g};
export const rbox=(w,h,d,r=.04)=>new RoundedBoxGeometry(w,h,d,3,Math.min(r,w/2.01,h/2.01,d/2.01));
export const caps=(r,l)=>new THREE.CapsuleGeometry(r,l,6,14);
export const sph=(r,a=26,b=20)=>new THREE.SphereGeometry(r,a,b);
export const cyl=(a,b,h,s=24)=>new THREE.CylinderGeometry(a,b,h,s);
export function ctex(w,h,draw,o={}){const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');draw(g,w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=16;Object.assign(t,o);t.userData={g};return t}
export const imgTex=async u=>{const t=await new THREE.TextureLoader().loadAsync(u);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=16;return t};
await Promise.all([document.fonts.load('900 60px I'),document.fonts.load('800 60px I'),document.fonts.load('700 60px I')]);

// ---------------------------------------------------------------- light + sky
export const hemi=new THREE.HemisphereLight(0xffffff,0xd9cdbb,1.55);scene.add(hemi);
export const sun=new THREE.DirectionalLight(0xfff3dc,2.1);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=sun.shadow.camera.bottom=-15;sun.shadow.camera.right=sun.shadow.camera.top=15;sun.shadow.camera.far=70;sun.shadow.bias=-.0006;sun.shadow.normalBias=.03;scene.add(sun,sun.target);
export let sunDir=new THREE.Vector3(6,21,15);
export function focusSun(x,z){sun.target.position.set(x,0,z);sun.position.set(x+sunDir.x,sunDir.y,z+sunDir.z)}
export const SKIES={day:['#4aa9ee','#a9dcf8','#e9f7fb',0xdff1f8,0xffffff,2.1,1.55],cloudy:['#8fb0c6','#bfd2dc','#e3ebee',0xdde6ea,0xf0f4ff,1.35,1.85],sunset:['#5b7fd0','#f6b78a','#ffe0a8',0xffdcb0,0xffd19a,2.2,1.4],noc:['#060a1a','#131c3e','#2b3560',0x182040,0xa9b8ff,.45,.85],morning:['#6cc0ee','#ffe3c2','#fff3dd',0xfff0dc,0xffe9c8,2.1,1.55]};
export function setSky(k){const [a,b,c,fog,sc,si,hi]=SKIES[k];scene.background=skyTex[k]??=ctex(8,512,(g,w,h)=>{const q=g.createLinearGradient(0,0,0,h);q.addColorStop(0,a);q.addColorStop(.42,b);q.addColorStop(.6,c);q.addColorStop(1,c);g.fillStyle=q;g.fillRect(0,0,w,h)});
  scene.fog??=new THREE.Fog(fog,38,150);scene.fog.color.set(fog);sun.color.set(sc);sun.intensity=si;hemi.intensity=hi}
const skyTex={};
// vehicle and facade textures glow a little at night, so lit signs, windows and people stay readable
const lit=(map,k=.42)=>toon(0xffffff,{map,...(street.noc?{emissive:0xffffff,emissiveMap:map,emissiveIntensity:k}:{})});
const beam=(g,x,y,z)=>{if(!street.noc)return;const m=mesh(new THREE.PlaneGeometry(1.5,1.5),new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,map:ctex(128,128,c=>{const q=c.createRadialGradient(64,64,0,64,64,64);q.addColorStop(0,'rgba(255,250,225,.95)');q.addColorStop(.2,'rgba(255,244,205,.4)');q.addColorStop(1,'rgba(255,240,190,0)');c.fillStyle=q;c.fillRect(0,0,128,128)})}),{x,y,z,cast:false,recv:false});m.rotation.y=PI/2;g.add(m)};

// ---------------------------------------------------------------- faces
const F0={eL:1,eR:1,px:0,py:0,ps:1,bY:0,bA:0,bR:0,mC:.35,mO:0,mW:.6,mV:0,te:0,lid:0,hap:0,tear:0,sw:0,bl:0,x:0,vein:0,sq:0};
export const FACE={neutral:{mC:.15,mW:.5},happy:{mC:.9,mW:.75,bY:.25,bl:.5},joy:{hap:1,mC:1,mO:.75,mW:.85,te:1,bY:.5,bl:.8},smug:{lid:.45,mC:.6,mW:.55,mV:.0,bR:.55,px:.35,bY:-.05},
  bored:{lid:.55,mC:-.12,mW:.45,bY:-.1,py:.15},flat:{lid:.3,mC:0,mW:.55,bY:-.15,bA:.05},worried:{bA:-.7,bY:.25,mV:1,mC:-.2,mW:.6,sw:.8,ps:.85},shock:{eL:1.3,eR:1.3,ps:.5,bY:.9,bA:-.2,mO:.9,mW:.38,mC:0},
  angry:{bA:1,bY:-.45,lid:.15,mC:-.7,mW:.65,vein:1},rage:{bA:1.1,bY:-.5,mC:-.4,mO:.75,mW:.85,te:1,vein:1,ps:.7},sad:{bA:-.9,bY:.15,mC:-.75,mW:.5,py:.35,ps:1.1},cry:{bA:-1,bY:.2,mC:-.6,mO:.55,mW:.7,tear:1,hap:.0,ps:1.15},
  crazy:{eL:1.35,eR:.95,ps:.45,mC:.8,mO:.45,mW:.95,te:1,bY:.6,bA:.2},ouch:{sq:1,mC:-.5,mO:.6,mW:.75,te:1,bY:-.3,bA:.5},sleep:{eL:0,eR:0,mC:.35,mW:.4},talk:{mC:.4,mO:.2,mW:.6,bY:.2},hope:{ps:1.35,bA:-.35,bY:.5,mC:.75,mW:.55,bl:.6},sus:{lid:.6,eR:.8,bR:.9,mC:-.15,mW:.4,px:-.5},cool:{lid:.4,mC:.75,mW:.6,bR:.4,bY:.1}};
export const faceOf=(n,extra)=>({...F0,...(typeof n==='string'?FACE[n]:n),...extra});
export function mixFace(a,b,u){const r={};for(const k in F0)r[k]=lerp(a[k],b[k],u);return r}
// keys = [[time, face name, overrides], ...]
export function track(keys,t,d=.13){let i=0;while(i<keys.length-1&&t>=keys[i+1][0])i++;const cur=faceOf(keys[i][1],keys[i][2]);if(!i||t-keys[i][0]>=d)return cur;return mixFace(faceOf(keys[i-1][1],keys[i-1][2]),cur,eio((t-keys[i][0])/d))}
function drawFace(g,p,o){const K='#17171d',skin=o.skin||'#ffffff',cx=[134,250],ey=172;g.clearRect(0,0,384,384);g.lineCap=g.lineJoin='round';
  if(p.bl>.05){g.fillStyle=`rgba(255,120,130,${.5*p.bl})`;for(const x of[84,300]){g.beginPath();g.ellipse(x,ey+66,30,18,0,0,7);g.fill()}}
  if(o.wrinkle){g.strokeStyle='rgba(23,23,29,.4)';g.lineWidth=5;for(const [x,s] of[[70,-1],[314,1]])for(const d of[-9,9]){g.beginPath();g.moveTo(x,ey+4+d);g.lineTo(x+s*20,ey+d*1.8);g.stroke()}}
  cx.forEach((x,i)=>{const open=i?p.eR:p.eL;g.strokeStyle=K;g.lineWidth=13;
    if(p.hap>.5){g.beginPath();g.moveTo(x-34,ey+14);g.quadraticCurveTo(x,ey-40,x+34,ey+14);g.stroke();return}
    if(p.sq>.5){const s=i?-1:1;g.beginPath();g.moveTo(x-s*26,ey-26);g.lineTo(x+s*22,ey);g.lineTo(x-s*26,ey+26);g.stroke();return}
    if(open<.12){g.beginPath();g.moveTo(x-32,ey+6);g.quadraticCurveTo(x,ey+22,x+32,ey+6);g.stroke();return}
    const rx=36*Math.min(1.12,.9+open*.1),ry=47*open;g.save();g.beginPath();g.ellipse(x,ey,rx,ry,0,0,7);g.fillStyle='#fff';g.fill();g.clip();const X=x+p.px*17,Y=ey+p.py*20,r=20*p.ps;g.fillStyle=K;g.beginPath();g.arc(X,Y,r,0,7);g.fill();g.fillStyle='#fff';g.beginPath();g.arc(X-r*.32,Y-r*.36,r*.3,0,7);g.fill();
    if(p.lid>.02){g.fillStyle=skin;g.fillRect(x-50,ey-ry-4,100,ry*2*p.lid);g.fillStyle=K;g.fillRect(x-50,ey-ry-4+ry*2*p.lid,100,9)}g.restore();g.lineWidth=9;g.beginPath();g.ellipse(x,ey,rx,ry,0,0,7);g.stroke();
    if(o.lash){const s=i?1:-1;g.lineWidth=8;for(const d of[0,1]){g.beginPath();g.moveTo(x+s*(rx-6+d*4),ey-ry*.62+d*18);g.lineTo(x+s*(rx+15+d*4),ey-ry*.62-14+d*22);g.stroke()}}});
  g.strokeStyle=K;g.lineWidth=14;cx.forEach((x,i)=>{const s=i?1:-1,y=ey-74-26*p.bY-(i?20*p.bR:0),d=17*p.bA;g.beginPath();g.moveTo(x-s*32,y+d);g.quadraticCurveTo(x,y-7,x+s*32,y-d);g.stroke()});
  if(o.glasses){g.strokeStyle=o.glasses;g.lineWidth=11;for(const x of cx){g.beginPath();g.arc(x,ey+2,51,0,7);g.stroke()}g.beginPath();g.moveTo(cx[0]+51,ey-4);g.quadraticCurveTo(192,ey-18,cx[1]-51,ey-4);g.stroke()}
  g.strokeStyle=K;g.lineWidth=12;const mx=192+p.px*5,my=276,w=70*p.mW,c=p.mC;
  if(p.mV>.5){g.beginPath();for(let i=0;i<=8;i++){const x=mx-w+i/8*2*w,y=my+(i%2?9:-7);i?g.lineTo(x,y):g.moveTo(x,y)}g.stroke()}
  else if(p.mO>.05){const up=my-16*c,mid=my+8*c,lo=my+34*c+128*p.mO;g.save();g.beginPath();g.moveTo(mx-w,up);g.quadraticCurveTo(mx,mid,mx+w,up);g.bezierCurveTo(mx+w*1.02,lo-14,mx-w*1.02,lo-14,mx-w,up);g.closePath();g.fillStyle='#5b1722';g.fill();g.clip();
    g.fillStyle='#f0707c';g.beginPath();g.ellipse(mx,my+30*c+92*p.mO,w*.62,34*p.mO+6,0,0,7);g.fill();if(p.te>.3){g.fillStyle='#fff';g.fillRect(mx-w-5,Math.min(up,mid)-20,2*w+10,34+10*p.mO)}g.restore();g.beginPath();g.moveTo(mx-w,up);g.quadraticCurveTo(mx,mid,mx+w,up);g.bezierCurveTo(mx+w*1.02,lo-14,mx-w*1.02,lo-14,mx-w,up);g.closePath();g.stroke()}
  else{g.beginPath();g.moveTo(mx-w,my-20*c);g.quadraticCurveTo(mx,my+34*c,mx+w,my-20*c);g.stroke()}
  if(p.sw>.05){g.fillStyle='#6fc6ff';g.strokeStyle=K;g.lineWidth=6;g.globalAlpha=Math.min(1,p.sw*1.4);const x=330,y=96;g.beginPath();g.moveTo(x,y-30);g.bezierCurveTo(x+26,y+2,x+18,y+26,x,y+26);g.bezierCurveTo(x-18,y+26,x-26,y+2,x,y-30);g.fill();g.stroke();g.globalAlpha=1}
  if(p.tear>.05){g.fillStyle='rgba(98,190,255,.95)';for(const x of cx){g.beginPath();g.moveTo(x-17,ey+46);g.lineTo(x+17,ey+46);g.lineTo(x+21,ey+46+170*p.tear);g.lineTo(x-21,ey+46+170*p.tear);g.closePath();g.fill()}}
  if(p.vein>.4){g.strokeStyle='#e2323c';g.lineWidth=8;const x=314,y=62;for(const [a,b] of[[-1,-1],[1,-1],[1,1],[-1,1]]){g.beginPath();g.moveTo(x+a*7,y+b*24);g.quadraticCurveTo(x+a*7,y+b*7,x+a*24,y+b*7);g.stroke()}}
}
const faceGeo=r=>new THREE.SphereGeometry(r,40,34,PI/2-1.02,2.04,PI/2-.98,1.96);

// ---------------------------------------------------------------- stickman
// pose = {lean,twist,hy,hp,hr,y, aL:[pitch,roll,elbow,froll], aR:[...], lL:[pitch,knee,roll], lR:[...]}
export const P0={lean:0,side:0,twist:0,hy:0,hp:0,hr:0,y:0,aL:[.05,.2,.2,0],aR:[.05,.2,.2,0],lL:[0,.02,.05],lR:[0,.02,.05],kL:[-.3,.3,.3,0],kR:[.3,.3,.3,0]};
export const pose=o=>({...P0,...o});
export function mixPose(a,b,u){const r={};for(const k in P0)r[k]=Array.isArray(P0[k])?P0[k].map((_,i)=>lerp(a[k][i],b[k][i],u)):lerp(a[k],b[k],u);return r}
export const POSE={
  stand:t=>pose({lean:.02+Math.sin(t*2.1)*.012,aL:[.06,.2,.22,0],aR:[.06,.2,.22,0],hr:Math.sin(t*1.1)*.03}),
  bored:t=>pose({lean:.13,hp:.12,hr:.12,aL:[.02,.07,.1,0],aR:[.02,.07,.1,0],lL:[.05,.1,.06],lR:[-.03,.02,.1]}),
  tap:t=>{const k=Math.max(0,Math.sin(t*13));return pose({aL:[.85,-.42,1.75,0],aR:[.78,-.42,1.8,0],lR:[.16+.12*k,.1,.1],lL:[-.03,0,.06],hr:Math.sin(t*2)*.04})},
  watch:t=>pose({aL:[1.0,-.35,1.55,0],aR:[.05,.18,.2,0],hp:.32,hy:.35,lean:.05}),
  phone:t=>pose({kR:[.19,.37,.44,1],aL:[.05,.16,.2,0],hp:.24,hy:-.1,lean:.03+Math.sin(t*2)*.01}),
  walk:(t,f=8,a=.55)=>{const s=Math.sin(t*f),c=Math.cos(t*f);return pose({lean:.07,aL:[-s*a*.95,.14,.35+.2*Math.max(0,-s),0],aR:[s*a*.95,.14,.35+.2*Math.max(0,s),0],lL:[s*a,.12+.75*Math.max(0,c),.02],lR:[-s*a,.12+.75*Math.max(0,-c),.02],hr:s*.05,y:0})},
  run:(t,f=15)=>{const s=Math.sin(t*f),c=Math.cos(t*f);return pose({lean:.34,hp:-.2,aL:[-s*1.1,.2,1.5,0],aR:[s*1.1,.2,1.5,0],lL:[s*.95+.15,.3+1.35*Math.max(0,c),.02],lR:[-s*.95+.15,.3+1.35*Math.max(0,-c),.02],y:.06*Math.abs(s)})},
  shuffle:(t,f=17)=>{const s=Math.sin(t*f),c=Math.cos(t*f);return pose({lean:.3,hp:-.18,aL:[.35-s*.2,.14,.7,0],aR:[.85+s*.25,.1,.45,0],lL:[s*.34,.1+.4*Math.max(0,c),.03],lR:[-s*.34,.1+.4*Math.max(0,-c),.03],hr:s*.05})},
  shrug:t=>pose({aL:[.35,.42,1.25,1.0],aR:[.35,.42,1.25,1.0],hr:.16,hp:-.05,y:0}),
  palm:t=>pose({kR:[.05,.86,.42,1],aL:[.05,.14,.2,0],hp:.36,lean:.12}),
  wave:t=>pose({aR:[.1,2.55,.35,Math.sin(t*13)*.45],aL:[.05,.18,.2,0],hr:-.08}),
  headhold:t=>pose({kL:[-.37,.93+Math.sin(t*17)*.01,.12,1],kR:[.37,.93-Math.sin(t*17)*.01,.12,1],lean:-.05,hp:-.12,lL:[.05,.1,.12],lR:[.05,.1,.12]}),
  cheer:t=>{const j=Math.abs(Math.sin(t*7));return pose({aL:[.1,2.65+Math.sin(t*14)*.18,.3,0],aR:[.1,2.65-Math.sin(t*14)*.18,.3,0],y:j*.26,lL:[.2*j,.45*j,.12],lR:[-.1*j,.45*j,.12],hp:-.15})},
  gaze:t=>pose({lean:.42+Math.sin(t*3)*.05,hp:-.3,hy:.0,aR:[.05,.2,.2,0],kR:[.17,1.03,.36,1],aL:[-.5,.25,.3,0],lL:[-.38,.05,.04],lR:[.18,.12,.06]}),
  drip:t=>pose({lean:.16,hp:.22,aL:[.12,.52,.15,0],aR:[.12,.52,.15,0],lL:[0,.06,.16],lR:[0,.06,.16]}),
  sit:t=>pose({lean:-.12,lL:[1.5,1.5,.08],lR:[1.5,1.5,.08],aL:[.35,.12,.7,0],aR:[.75,-.05,1.5,0],hp:.12}),
  sitx:t=>pose({lean:-.2,lL:[1.5,1.5,.05],lR:[1.78,.95+Math.sin(t*5)*.12,-.18],aL:[.95,-.05,1.35,0],aR:[.72,-.08,1.5,0],hp:.14}),
  ask:t=>pose({lean:.24,aR:[1.15,.15,.55,0],aL:[.4,.5,1.2,.7],hp:-.02,hr:Math.sin(t*9)*.06}),
  jump:(t,u)=>pose({y:Math.sin(cl(u)*PI)*.5,aL:[.4,1.3,.4,0],aR:[.4,1.3,.4,0],lL:[.7,1.1,.05],lR:[.4,1.0,.05]}),
  step:(t,u)=>{const k=Math.sin(cl(u)*PI);return pose({lean:.1,lL:[.8*k,1.0*k,.02],lR:[-.25*k,.2*k,.02],aL:[-.3*k,.15,.3,0],aR:[.4*k,.15,.4,0]})}};
const TH=.37,SH=.37,UA=.31,FA=.32,HIP=.74;
export function stick(o={}){const g=new THREE.Group(),b=G();g.add(b);const s=o.scale||1;const limbM=flat(o.limb??INK);
  const hip=G();hip.position.y=HIP;b.add(hip);
  const shirt=toon(o.shirt??0xffb11b);const tor=mesh(new THREE.CylinderGeometry(.115,.155,.44,20,1),shirt,{y:.225,o:5});hip.add(tor);hip.add(mesh(sph(.115),shirt,{y:.445}));
  if(o.skirt){const sk=mesh(new THREE.CylinderGeometry(.15,.33,.46,24,1),toon(o.skirt),{y:-.12,o:5});hip.add(sk)}
  if(o.shirtBand)hip.add(mesh(new THREE.CylinderGeometry(.139,.147,.09,20,1,true),toon(o.shirtBand),{y:.14}));
  hip.add(mesh(cyl(.035,.035,.14,10),limbM,{y:.53,cast:false}));
  const neck=G();neck.position.y=.52;hip.add(neck);const head=G();head.position.y=.34;neck.add(head);const R=.345;
  const skin=o.skin??0xffffff;head.add(mesh(sph(R,36,28),toon(skin,{emissive:skin,emissiveIntensity:.16}),{o:7}));
  const ft=ctex(384,384,()=>{});const fm=mesh(faceGeo(R*1.012),flat(0xffffff,{map:ft,transparent:true,polygonOffset:true,polygonOffsetFactor:-2}),{cast:false,recv:false});fm.renderOrder=2;head.add(fm);
  const hairM=toon(o.hairCol??0x2a2028);
  const hairs=[];if(o.hair==='tuft')for(const [a,l,x] of[[-.55,.2,-.05],[-.05,.27,0],[.5,.21,.05]]){const q=G();q.position.set(x,R*.93,0);q.rotation.z=-a;const c=mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(),new THREE.Vector3(0,l*.7,0),new THREE.Vector3(.09*Math.sign(a||1),l,0)),8,.021,8),flat(INK),{cast:false});q.add(c);head.add(q);hairs.push([q,-a])}
  if(o.hair==='bun'){const top=mesh(new THREE.SphereGeometry(R*1.07,32,20,0,PI*2,0,PI*.44),hairM,{y:.015,z:-.03,o:5});top.rotation.x=-.32;head.add(top);head.add(mesh(sph(.15),hairM,{y:.42,z:-.12,o:5}))}
  if(o.hair==='short'){const top=mesh(new THREE.SphereGeometry(R*1.06,32,20,0,PI*2,0,PI*.4),hairM,{y:.02,z:-.03,o:5});top.rotation.x=-.42;head.add(top)}
  if(o.hair==='pony'){const top=mesh(new THREE.SphereGeometry(R*1.06,32,20,0,PI*2,0,PI*.42),hairM,{y:.02,z:-.03,o:5});top.rotation.x=-.38;head.add(top);const pt=mesh(caps(.085,.28),hairM,{y:.1,z:-.42,o:5});pt.rotation.x=.55;head.add(pt)}
  if(o.hat==='cap'){const c=mesh(new THREE.SphereGeometry(R*1.08,32,18,0,PI*2,0,PI*.42),toon(o.hatCol??0x2fae66),{y:.03,o:5});c.rotation.x=o.capBack?.28:-.34;head.add(c);const v=mesh(rbox(.36,.045,.26,.02),toon(o.hatCol??0x2fae66),{y:o.capBack?.17:.27,z:o.capBack?-.42:.4,o:4});v.rotation.x=o.capBack?-.2:-.22;head.add(v)}
  if(o.hat==='bucket'){head.add(mesh(cyl(.25,.33,.22,28),toon(o.hatCol??0xe9c46a),{y:.32,o:5}));head.add(mesh(cyl(.34,.46,.07,28),toon(o.hatCol??0xe9c46a),{y:.2,o:5}))}
  if(o.hat==='fedora'){head.add(mesh(cyl(.21,.29,.26,28),toon(o.hatCol??0x5a4636),{y:.38,o:5}));head.add(mesh(cyl(.46,.46,.035,32),toon(o.hatCol??0x5a4636),{y:.25,o:5}))}
  const joint=(par,x,y,la,lb,ra,end)=>{const a=G();a.position.set(x,y,0);a.rotation.order='ZXY';par.add(a);a.add(mesh(caps(ra,la),limbM,{y:-la/2}));const b=G();b.position.y=-la;b.rotation.order='ZXY';a.add(b);b.add(mesh(caps(ra,lb),limbM,{y:-lb/2}));const e=G();e.position.y=-lb;b.add(e);e.add(end());return{a,b,e}};
  const hand=()=>mesh(sph(.066,16,12),toon(skin),{o:4}),foot=()=>{const f=mesh(sph(.075,18,12),toon(o.shoe??0xffffff),{z:.045,y:-.005,o:4});f.scale.set(.95,.72,1.6);return f};
  const aL=joint(hip,-.135,.41,UA,FA,.034,hand),aR=joint(hip,.135,.41,UA,FA,.034,hand),lL=joint(b,-.08,HIP,TH,SH,.038,foot),lR=joint(b,.08,HIP,TH,SH,.038,foot);
  if(o.pack){const p=mesh(rbox(.3,.36,.17,.06),toon(o.pack),{y:.27,z:-.21,o:5});hip.add(p);hip.add(mesh(rbox(.2,.14,.05,.02),toon(o.pack2??0xffffff),{y:.2,z:-.31,o:3}));for(const x of[-.09,.09])hip.add(mesh(rbox(.035,.36,.02,.01),toon(o.pack),{x,y:.28,z:.135,cast:false}))}
  if(o.scarf){hip.add(mesh(new THREE.TorusGeometry(.115,.055,10,22),toon(o.scarf),{y:.5,o:4}).rotateX(PI/2));const t2=mesh(rbox(.09,.26,.035,.015),toon(o.scarf),{x:.07,y:.34,z:.15,o:4});hip.add(t2)}
  if(o.cane){const c=G();c.add(mesh(cyl(.018,.018,.7,10),toon(0x8a5a34),{y:-.33}));const h=mesh(new THREE.TorusGeometry(.055,.018,8,14,PI),toon(0x8a5a34),{z:0});h.rotation.y=PI/2;h.position.set(0,.02,-.05);c.add(h);aR.e.add(c);c.rotation.x=.45;g.userData.cane=c}
  if(o.bag){const q=G(mesh(rbox(.24,.2,.09,.04),toon(o.bag),{y:-.2,o:4}));const h=mesh(new THREE.TorusGeometry(.07,.013,8,16,PI),flat(INK),{y:-.1});q.add(h);aL.e.add(q);g.userData.bag=q}
  const pm=G(mesh(rbox(.13,.24,.02,.012),toon(0x20242e),{o:3}));const ps=mesh(new THREE.PlaneGeometry(.108,.21),flat(0x6cc1ff),{z:.0115,cast:false});pm.add(ps);pm.position.set(0,-.05,.07);pm.rotation.x=-1.1;pm.visible=false;aR.e.add(pm);
  const cup=G(mesh(cyl(.055,.042,.13,16),toon(0xffffff),{o:3}),mesh(cyl(.058,.058,.025,16),toon(0x7a4a2c),{y:.07}));cup.position.set(0,-.04,.07);cup.visible=false;aL.e.add(cup);
  scene.add(g);g.scale.setScalar(s);
  const u={hairs,b,hip,neck,head,aL,aR,lL,lR,ft,phone:pm,cup,o:{skin:'#ffffff',...(o.face||{})},s,seed:o.seed??Math.random()*10,last:''};g.userData=Object.assign(g.userData,u);return g}
// two-bone reach: pulls a hand to a point in torso space, weight in k[3]
const DN=new THREE.Vector3(0,-1,0);function reach(j,k,s){const w=k[3];if(w<.01)return;const S=j.a.position,T=new THREE.Vector3(k[0],k[1],k[2]).sub(S);let d=Math.min(T.length(),(UA+FA)*.995);T.normalize();const ca=(UA*UA+d*d-FA*FA)/(2*UA*d),pole=new THREE.Vector3(s,-.55,.1),n=pole.addScaledVector(T,-pole.dot(T)).normalize();const E=T.clone().multiplyScalar(UA*ca).addScaledVector(n,UA*Math.sqrt(Math.max(0,1-ca*ca)));const e=j.e?FA:FA,U=E.clone().normalize(),F=T.clone().multiplyScalar(d).sub(E).normalize(),q1=new THREE.Quaternion().setFromUnitVectors(DN,U),q2=new THREE.Quaternion().setFromUnitVectors(DN,F);j.a.quaternion.slerp(q1,Math.min(1,w));j.b.quaternion.slerp(q1.clone().invert().multiply(q2),Math.min(1,w))}
export function setPose(g,p){const u=g.userData;u.hip.rotation.set(p.lean,p.twist,p.side);u.neck.rotation.set(p.hp-p.lean*.55,p.hy,p.hr);
  const A=(j,q,s)=>{j.a.rotation.set(-q[0],0,s*q[1]);j.b.rotation.set(-q[2],0,s*q[3])};A(u.aL,p.aL,-1);A(u.aR,p.aR,1);reach(u.aL,p.kL,-1);reach(u.aR,p.kR,1);
  const L=(j,q,s)=>{j.a.rotation.set(-q[0],0,s*q[2]);j.b.rotation.set(q[1],0,0);j.e.rotation.set(q[0]-q[1],0,0)};L(u.lL,p.lL,-1);L(u.lR,p.lR,1);
  const fy=q=>HIP-TH*Math.cos(q[0])-SH*Math.cos(q[0]-q[1]);u.b.position.y=.05-Math.min(fy(p.lL),fy(p.lR))+p.y}
export function setFace(g,f,t,o={}){const u=g.userData;f={...f};const bt=(t+u.seed)%3.1;if(!o.noblink&&f.hap<.5&&bt<.13){const k=Math.abs(bt-.065)/.065;f.eL*=k;f.eR*=k}
  if(o.talk!==undefined){f.mO=Math.max(f.mO*(o.talk>.02?.2:1),o.talk*.85);if(o.talk>.02){f.mW=Math.min(f.mW,.62)-.12*o.talk;f.mV=0}}
  Object.assign(u.o,o.opts||{});const key=JSON.stringify(f)+JSON.stringify(u.o);if(key!==u.last){u.last=key;drawFace(u.ft.userData.g,f,u.o);u.ft.needsUpdate=true}}
export function put(g,x,y,z,ry=0){g.position.set(x,y,z);g.rotation.y=ry}

// ---------------------------------------------------------------- pigeon
export function pigeon(o={}){const g=new THREE.Group(),b=G();g.add(b);const gull=o.gull,k=o.col||(gull?[0xffffff,0xa9b6c4,0x23272f]:[0x8f9db8,0xaab7cf,0x3a4258]);
  const body=mesh(sph(.2,28,20),toon(k[0]),{y:.36,o:4});body.scale.set(1,.98,1.5);body.rotation.x=-.3;b.add(body);
  const chest=mesh(sph(.165,24,18),toon(gull?0xffffff:0x8667b5),{y:.45,z:.17,o:4});chest.scale.set(1,1.05,.95);b.add(chest);
  const tail=mesh(rbox(.17,.045,.3,.02),toon(gull?0xffffff:k[2]),{y:.27,z:-.34,o:4});tail.rotation.x=.3;b.add(tail);
  const nk=G();nk.position.set(0,.5,.2);b.add(nk);nk.add(mesh(new THREE.CylinderGeometry(.088,.135,.2,20),toon(gull?0xffffff:0x3fa58c),{y:.07,o:4}));
  const hd=G();hd.position.set(0,.24,.03);nk.add(hd);hd.add(mesh(sph(.135,26,20),toon(k[0]),{o:4}));
  const eyes=[];for(const s of[-1,1]){const e=G();e.position.set(s*.07,.035,.085);e.add(mesh(sph(.062,20,16),toon(0xffffff,{emissive:0xffffff,emissiveIntensity:.2}),{o:3}));const pu=mesh(sph(.028,14,10),flat(INK),{z:.045,cast:false});e.add(pu);
    const lid=mesh(new THREE.SphereGeometry(.0655,20,12,0,PI*2,0,PI*.5),toon(k[1]),{cast:false});e.add(lid);const br=mesh(caps(.012,.075),flat(INK),{y:.085,z:.035,cast:false});br.rotation.z=PI/2;e.add(br);hd.add(e);eyes.push({pu,lid,br,s})}
  const bk=G();bk.position.set(0,-.02,.125);const up=mesh(new THREE.ConeGeometry(gull?.05:.038,gull?.24:.13,14),toon(gull?0xffc21f:0x4b4b55),{z:gull?.1:.05,o:3});up.rotation.x=PI/2;bk.add(up);bk.add(mesh(sph(.032,12,10),toon(0xffffff),{y:.022,z:.012}));const lo=G();const lm=mesh(new THREE.ConeGeometry(gull?.04:.028,gull?.2:.1,12),toon(gull?0xf0a818:0x3b3b44),{z:gull?.085:.04});lm.rotation.x=PI/2;lo.add(lm);lo.position.y=-.018;bk.add(lo);hd.add(bk);
  const wing=s=>{const w=G();w.position.set(s*.17,.46,.06);const fold=mesh(sph(.17,20,14),toon(k[1]),{x:s*.035,y:-.07,z:-.14,o:4});fold.scale.set(.3,.72,1.55);fold.rotation.x=-.2;w.add(fold);
     for(const z of[-.2,-.3])fold.add(mesh(rbox(.03,.24,.04,.01),toon(k[2]),{x:s*.17,y:-.02,z:z/1.55+.02,cast:false}));
     const sp=G();const m1=mesh(sph(.2,20,12),toon(k[1]),{x:s*.2,z:-.04,o:4});m1.scale.set(1.15,.13,.8);const m2=mesh(sph(.2,20,12),toon(k[2]),{x:s*.46,z:-.1,o:4});m2.scale.set(1.15,.1,.55);sp.add(m1,m2);sp.visible=false;w.add(sp);b.add(w);return{w,fold,sp,m2,s}};
  const wL=wing(-1),wR=wing(1);
  const leg=s=>{const l=G();l.position.set(s*.075,.22,.02);l.add(mesh(cyl(.017,.017,.2,8),toon(0xe8615f),{y:-.1}));for(const a of[-.55,0,.55]){const t=mesh(caps(.013,.075),toon(0xe8615f),{y:-.205,z:.04,cast:false});t.rotation.set(PI/2,0,-a);t.position.x=Math.sin(a)*.04;l.add(t)}g.add(l);return l};
  const lL=leg(-1),lR=leg(1);
  if(o.pack){const p=mesh(rbox(.2,.2,.13,.04),toon(o.pack),{y:.52,z:-.14,o:4});p.rotation.x=-.5;b.add(p)}
  if(o.tie){const q=mesh(new THREE.ConeGeometry(.045,.2,4),toon(o.tie),{y:.4,z:.335,o:3});q.rotation.set(-.25,0,0);b.add(q);b.add(mesh(sph(.03),toon(o.tie),{y:.51,z:.325,o:3}))}
  const ph=G(mesh(rbox(.14,.25,.02,.012),toon(0x20242e),{o:3}),mesh(new THREE.PlaneGeometry(.115,.22),flat(0x6cc1ff),{z:.012,cast:false}));ph.position.set(.27,.42,.3);ph.rotation.set(-.3,-.35,0);ph.visible=false;b.add(ph);
  scene.add(g);const sc=o.scale||1;g.scale.setScalar(sc);g.userData={b,nk,hd,eyes,lo,wL,wR,lL,lR,tail,phone:ph,s:sc,seed:o.seed??Math.random()*9};return g}
// m: walk|stand|peck|fly|spread   f:{lid,br,px,py,open}
export function setPigeon(g,m,t,f={}){const u=g.userData,T=t+u.seed;let ph=0,bob=0,by=0,pitch=0,hx=f.hx||0,hp=f.hp||0;const walk=m==='walk',fly=m==='fly',spr=m==='spread';
  u.lL.rotation.x=u.lR.rotation.x=0;u.lL.visible=u.lR.visible=true;
  if(walk){const w=T*(f.sp||13);u.lL.rotation.x=Math.sin(w)*.6;u.lR.rotation.x=-Math.sin(w)*.6;const q=(w/PI)%1;bob=q<.3?q/.3:1-(q-.3)/.7;bob=(bob-.5)*.11;by=Math.abs(Math.sin(w))*.015}
  if(m==='peck'){const c=(T*.9)%2.4;if(c<.9){hp=1.15*Math.abs(Math.sin(c/.9*PI*3))*.8+.35;pitch=.35}else hx=Math.sin(T*2)*.7}
  if(fly){pitch=.42;u.lL.rotation.x=u.lR.rotation.x=1.2;by=-Math.sin(T*(f.flap||26))*.03}
  u.b.rotation.x=pitch;u.b.position.y=by;u.nk.position.z=.2+bob;u.nk.rotation.set(hp*.6,0,0);u.hd.rotation.set(hp*.5,hx,f.hr||0);
  for(const w of[u.wL,u.wR]){const open=fly||spr;w.fold.visible=!open;w.sp.visible=open;const a=fly?Math.sin(T*(f.flap||26))*.95+.15:(spr?.55*(f.amt??1)+Math.sin(T*9)*.06:0);w.w.rotation.z=w.s*a;w.sp.scale.setScalar(spr?(f.amt??1):1);w.m2.rotation.z=w.s*(fly?Math.sin(T*(f.flap||26)-.7)*.35:.1)}
  const bl=(T%2.7)<.11;for(const e of u.eyes){const lid=bl?1:(f.lid??.18);e.lid.rotation.x=lerp(-1.75,.35,lid);e.lid.visible=lid>.02;e.pu.position.set((f.px||0)*.024,(f.py||0)*.024,.043);const ps=f.ps||1;e.pu.scale.setScalar(ps);e.br.visible=!!f.brow;e.br.rotation.z=PI/2+e.s*(f.ba||0);e.br.position.y=.08+(f.by||0)*.03}
  u.lo.rotation.x=(f.open||0)*.65}
export function flyPath(g,t,t0,t1,a,c,b,f={}){const k=cl((t-t0)/(t1-t0));const q=(p0,p1,p2)=>(1-k)*(1-k)*p0+2*(1-k)*k*p1+k*k*p2;const p=[0,1,2].map(i=>q(a[i],c[i],b[i])),k2=Math.min(1,k+.02),d=[0,1,2].map(i=>((1-k2)*(1-k2)*a[i]+2*(1-k2)*k2*c[i]+k2*k2*b[i])-p[i]);g.position.set(...p);if(k<.99)g.rotation.y=Math.atan2(d[0],d[2]);setPigeon(g,'fly',t,{lid:.1,...f})}


// ---------------------------------------------------------------- vehicles
export const ZET='#2c83db',ZETD='#1f66b4';
const T_W=1.15,T_Y0=.28,T_Y1=3.36,FS=420;
export function rr(g,x,y,w,h,r){g.beginPath();g.roundRect(x,y,w,h,r)}
export function zetLogo(g,x,y,s,col='#fff'){g.save();g.translate(x,y);g.transform(1,0,-.28,1,0,0);g.fillStyle=col;g.font=`900 ${s}px I`;g.textAlign='center';g.textBaseline='middle';g.fillText('ZET',0,0);g.restore()}
export function led(g,txt,cx,cy,size,maxw,col){g.save();g.font=`800 ${size}px I`;g.textAlign='center';g.textBaseline='middle';g.fillStyle=col;g.shadowColor=col;g.shadowBlur=size*.18;g.fillText(txt,cx,cy,maxw);g.restore()}
export function glass(g,x,y,w,h,r,cr){g.save();if(cr)cr();else rr(g,x,y,w,h,r);const q=g.createLinearGradient(x,y,x,y+h);q.addColorStop(0,'#1c3347');q.addColorStop(1,'#5f8caa');g.fillStyle=q;g.fill();g.clip();return()=>{g.fillStyle='rgba(255,255,255,.13)';g.beginPath();g.moveTo(x+w*.12,y+h);g.lineTo(x+w*.42,y);g.lineTo(x+w*.6,y);g.lineTo(x+w*.3,y+h);g.fill();g.restore()}}
// body whose nose and tail are rounded in plan: rows = [height, half width, nose x, tail x offset]; groups 0 nose 1 tail 2 right 3 left 4 roof
export function loft({L,rows,nF,aF,nR,aR,y0,y1,W2}){const NF=30,P=[],UV=[],I=[[],[],[],[],[]],v=y=>(y-y0)/(y1-y0);
  const strip=(grp,pts,uv)=>{const n0=P.length/3,m=pts[0].length;pts.forEach((row,j)=>row.forEach((p,i)=>{P.push(...p);UV.push(...uv(p))}));for(let j=0;j<pts.length-1;j++){const G=grp<4&&rows[j][0]>=3.0?4:grp;for(let i=0;i<m-1;i++){const a=n0+j*m+i,b=a+1,c=a+m,d=c+1;I[G].push(a,b,d,a,d,c)}}};
  const zs=hw=>Array.from({length:NF+1},(_,i)=>lerp(hw,-hw,i/NF)),fx=(r,z)=>r[2]-aF*Math.pow(Math.abs(z)/r[1],nF),bx=(r,z)=>-L+r[3]+aR*Math.pow(Math.abs(z)/r[1],nR);
  strip(0,rows.map(r=>zs(r[1]).map(z=>[fx(r,z),r[0],z])),p=>[(W2-p[2])/(2*W2),v(p[1])]);
  strip(1,rows.map(r=>zs(r[1]).reverse().map(z=>[bx(r,z),r[0],z])),p=>[(p[2]+W2)/(2*W2),v(p[1])]);
  strip(2,rows.map(r=>[0,.5,1].map(u=>[lerp(bx(r,r[1]),fx(r,r[1]),u),r[0],r[1]])),p=>[(p[0]+L)/L,v(p[1])]);
  strip(3,rows.map(r=>[0,.5,1].map(u=>[lerp(fx(r,r[1]),bx(r,r[1]),u),r[0],-r[1]])),p=>[-p[0]/L,v(p[1])]);
  const mk=()=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(UV,2));let s=0;I.forEach((q,i)=>{g.addGroup(s,q.length,i);s+=q.length});g.setIndex(I.flat());g.computeVertexNormals();return g};const geo=mk(),hull=mk();return{geo,hull}}
export function pax(g,x,y,r,face,shirt){g.save();g.lineCap='round';g.fillStyle=shirt;rr(g,x-r*.75,y+r*.85,r*1.5,r*2.6,r*.5);g.fill();g.fillStyle='#fff';g.strokeStyle='#17171d';g.lineWidth=r*.13;g.beginPath();g.arc(x,y,r,0,7);g.fill();g.stroke();g.fillStyle='#17171d';g.lineWidth=r*.13;
  if(face==='sq'){for(const s of[-1,1]){g.beginPath();g.moveTo(x+s*r*.55,y-r*.32);g.lineTo(x+s*r*.2,y-r*.08);g.lineTo(x+s*r*.55,y+r*.12);g.stroke()}g.beginPath();for(let i=0;i<=8;i++){const xx=x-r*.45+i/8*r*.9,yy=y+r*.48+(i%2?r*.1:-r*.06);i?g.lineTo(xx,yy):g.moveTo(xx,yy)}g.stroke()}
  else{for(const s of[-1,1]){g.beginPath();g.ellipse(x+s*r*.34,y-r*.08,r*.1,r*.17,0,0,7);g.fill()}g.beginPath();if(face==='o'){g.ellipse(x,y+r*.45,r*.16,r*.22,0,0,7);g.fill()}else if(face==='sad'){g.arc(x,y+r*.72,r*.32,PI+.4,-.4);g.stroke()}else{g.arc(x,y+r*.2,r*.36,.35,PI-.35);g.stroke()}}g.restore()}
export const SHIRTS=['#e4572e','#f3a712','#4ea55c','#a569bd','#ef6f8e','#34a0a4','#f2f2f2'];
// low-floor ZET tram (TMK 2200 look): nose at local x=0, body towards -x; people board on the side facing the pavement
export function tram({line='5',dest='PREČKO',num='2207',mods,load='some',seed=1,novi=+num>=2401}={}){mods??=novi?3:5;const FM=novi?7.6:7.3,MM=5.6,GAP=.32,LC=novi?'#ffa62b':'#d3f53c',L=mods===5?FM*2+MM*3+GAP*4:FM*2+MM+GAP*2;const s=256,w=Math.min(8192,Math.round(L*s)),S=w/L,h=Math.round((T_Y1-T_Y0)*S);
  const secs=[];{let x=0;for(let i=0;i<mods;i++){const ln=i===0||i===mods-1?FM:MM;secs.push([x,ln]);x+=ln+GAP}}const doors=[];secs.forEach(([x0,ln],i)=>doors.push([i===0?x0+3.6:x0+ln/2-.65,1.3]));
  const Y=y=>(T_Y1-y)*S;
  const side=right=>ctex(w,h,g=>{const r=rnd(seed*17+(right?3:9)),X=d=>right?w-d*S:d*S,box=(d,wd,y1,y0,c,rad=0)=>{g.fillStyle=c;rr(g,Math.min(X(d),X(d+wd)),Y(y1),wd*S,(y1-y0)*S,rad);g.fill()};
    g.fillStyle=ZET;g.fillRect(0,0,w,h);box(0,L,.62,.28,'#1b4f8c');if(novi){box(0,L,3.0,1.12,'#141a22');for(const [a,b,c] of[[.75,2.3,.9],[L-2.6,L-.75,L-.9]]){g.fillStyle='#f3f5f2';g.beginPath();g.moveTo(X(a),Y(3.36));g.lineTo(X(b),Y(3.36));g.lineTo(X(c),Y(2.9));g.fill()}}else box(0,L,1.06,1.0,'#8cc4f5');
    secs.forEach(([x0,ln],i)=>{const a=i===0?x0+.95:x0+.18,b=i===mods-1?x0+ln-.95:x0+ln-.18;const e=glass(g,Math.min(X(a),X(b)),Y(2.86),(b-a)*S,1.62*S,.16*S);
      const n=load==='full'?9:load==='empty'?0:Math.round(ln/1.45);for(let k=0;k<n;k++){const d=lerp(a+.4,b-.4,(k+.2+r()*.6)/n);pax(g,X(d),Y(1.98+r()*.12),.2*S,load==='full'?['sq','o','sad'][Math.floor(r()*3)]:r()<.8?'s':'o',SHIRTS[Math.floor(r()*7)])}e();
      g.fillStyle='#10151c';for(let d=a+1.45;d<b-.5;d+=1.45)g.fillRect(X(d)-.03*S,Y(2.86),.06*S,1.62*S)});
    if(right)doors.forEach(([d,wd])=>{box(d-.06,wd+.12,2.98,.4,'#10151c',.05*S);for(const q of[0,1]){const x=d+q*wd/2+.03;box(x,wd/2-.06,2.92,.45,'#2467a8',.05*S);box(x+.07,wd/2-.2,2.8,.75,'#7fb0cf',.05*S)}});
    for(let i=0;i<mods-1;i++){const d=secs[i][0]+secs[i][1];box(d,GAP,3.36,.28,'#2a2e36');for(let k=1;k<5;k++)box(d+k*GAP/5,.02,3.36,.28,'#4a505b')}
    secs.forEach(([x0,ln],i)=>{if(i%2)zetLogo(g,X(x0+(right?ln*.2:ln/2)),Y(.83),.36*S)});g.fillStyle='#fff';g.font=`900 ${.24*S}px I`;g.textAlign='center';g.textBaseline='middle';g.fillText(num,X(1.9),Y(.83));
    box(2.0,1.5,2.84,2.56,'#0a0e12',.04*S);led(g,line+' '+dest,X(2.75),Y(2.7),.2*S,1.36*S,LC)});
  const fw=Math.round(2*T_W*FS),fh=Math.round((T_Y1-T_Y0)*FS),fz=z=>(z+T_W)*FS,fy=y=>(T_Y1-y)*FS;
  const poly=(g,c,pts)=>{g.fillStyle=c;g.beginPath();pts.forEach((q,i)=>q.length===2?(i?g.lineTo:g.moveTo).call(g,fz(q[0]),fy(q[1])):g.quadraticCurveTo(fz(q[0]),fy(q[1]),fz(q[2]),fy(q[3])));g.closePath();g.fill()};
  const novo=rear=>ctex(fw,fh,g=>{g.fillStyle=ZET;g.fillRect(0,0,fw,fh);g.lineJoin='round';poly(g,'#12161d',[[-1.12,3.36],[1.12,3.36],[1.15,1.3],[.6,1.1,.3,.98],[-.3,.98],[-.6,1.1,-1.15,1.3]]);
    const ws=()=>{g.beginPath();g.moveTo(fz(-.86),fy(2.86));g.lineTo(fz(.86),fy(2.86));g.quadraticCurveTo(fz(.96),fy(2.2),fz(.9),fy(1.68));g.quadraticCurveTo(fz(0),fy(1.3),fz(-.9),fy(1.68));g.quadraticCurveTo(fz(-.96),fy(2.2),fz(-.86),fy(2.86));g.closePath()},e=glass(g,fz(-.92),fy(2.86),1.84*FS,1.5*FS,0,ws);
    g.fillStyle='#0c0f14';g.fillRect(fz(-.7),fy(2.8),1.4*FS,.36*FS);led(g,rear?line:line+'  '+dest,fz(0),fy(2.61),.25*FS,1.28*FS,LC);if(!rear){pax(g,fz(-.12),fy(2.0),.2*FS,'s','#1d3f6e');g.fillStyle='#f1ead8';g.beginPath();g.ellipse(fz(0),fy(1.5),.78*FS,.2*FS,0,0,7);g.fill()}e();
    g.strokeStyle='#05070a';g.lineCap='round';g.lineWidth=14;g.beginPath();g.moveTo(fz(.08),fy(1.3));g.lineTo(fz(.42),fy(1.9));g.stroke();
    poly(g,'#f1ead8',[[-1.15,1.56],[-.7,1.42,-.26,1.24],[-.12,1.13],[.12,1.13],[.26,1.24],[.7,1.42,1.15,1.56],[1.15,1.47],[.75,1.36,.46,1.14],[.34,.92],[-.34,.92],[-.46,1.14],[-.75,1.36,-1.15,1.47]]);
    for(const q of[-1,1]){poly(g,'#0b0f15',[[q*1.15,1.44],[q*.76,1.33,q*.49,1.13],[q*.4,.97],[q*.8,1.0,q*1.15,1.14]]);g.fillStyle=rear?'#ff4a3c':'#f4fbff';rr(g,fz(q*.86)-.12*FS,fy(1.29),.24*FS,.14*FS,.05*FS);g.fill();g.fillStyle='#17334f';g.beginPath();g.arc(fz(q*.76),fy(.54),.055*FS,0,7);g.fill()}
    g.strokeStyle='rgba(12,45,90,.75)';g.lineWidth=6;g.beginPath();g.moveTo(fz(-1.02),fy(.34));g.quadraticCurveTo(fz(-1.0),fy(.8),fz(-.6),fy(.84));g.lineTo(fz(.6),fy(.84));g.quadraticCurveTo(fz(1.0),fy(.8),fz(1.02),fy(.34));g.stroke();
    g.fillStyle='#fff';g.font=`900 ${.14*FS}px I`;g.textAlign='center';g.textBaseline='middle';g.fillText(num,fz(-.42),fy(.73));zetLogo(g,fz(.12),fy(.73),.17*FS);poly(g,'#1b222c',[[-.46,.61],[.46,.61],[.54,.55,.56,.42],[-.56,.42],[-.54,.55,-.46,.61]])});
  const front=novi?novo:rear=>ctex(fw,fh,g=>{g.fillStyle=ZET;g.fillRect(0,0,fw,fh);g.lineJoin='round';const ws=()=>{g.beginPath();g.moveTo(fz(-.8),fy(2.93));g.quadraticCurveTo(fz(0),fy(3.0),fz(.8),fy(2.93));g.quadraticCurveTo(fz(1.0),fy(2.1),fz(.9),fy(1.36));g.quadraticCurveTo(fz(0),fy(1.12),fz(-.9),fy(1.36));g.quadraticCurveTo(fz(-1.0),fy(2.1),fz(-.8),fy(2.93));g.closePath()};
    ws();g.lineWidth=26;g.strokeStyle='#1a1f27';g.stroke();const e=glass(g,fz(-.86),fy(2.93),1.72*FS,1.75*FS,0,ws);
    if(!rear){g.fillStyle='#0a0e12';g.fillRect(fz(-.86),fy(2.9),1.72*FS,.36*FS);led(g,line+' '+dest,fz(0),fy(2.71),.2*FS,1.42*FS,'#d3f53c');pax(g,fz(.12),fy(2.02),.2*FS,'s','#1d3f6e');g.strokeStyle='#1d3f6e';g.lineWidth=.05*FS;g.beginPath();g.arc(fz(.12),fy(2.09),.185*FS,PI*1.08,PI*1.92);g.stroke();
      const d=g.createLinearGradient(0,fy(1.62),0,fy(1.2));d.addColorStop(0,'#f4f7f8');d.addColorStop(1,'#c3d0d6');g.fillStyle=d;g.beginPath();g.ellipse(fz(0),fy(1.3),.66*FS,.29*FS,0,0,7);g.fill()}
    else{g.fillStyle='#0a0e12';rr(g,fz(-.3),fy(2.75),.6*FS,.28*FS,8);g.fill();led(g,line,fz(0),fy(2.61),.2*FS,.5*FS,'#d3f53c')}
    e();g.strokeStyle='#0b0f14';g.lineCap='round';g.lineWidth=15;g.beginPath();g.moveTo(fz(.02),fy(1.2));g.lineTo(fz(.38),fy(1.98));g.stroke();g.lineWidth=9;g.beginPath();g.moveTo(fz(.2),fy(1.35));g.lineTo(fz(.5),fy(2.15));g.stroke();
    g.strokeStyle='rgba(12,45,90,.75)';g.lineWidth=6;g.beginPath();g.moveTo(fz(-1.12),fy(1.28));g.bezierCurveTo(fz(-.7),fy(1.05),fz(-.4),fy(.98),fz(0),fy(.98));g.bezierCurveTo(fz(.4),fy(.98),fz(.7),fy(1.05),fz(1.12),fy(1.28));g.stroke();
    for(const s of[-1,1]){g.fillStyle='#17334f';g.beginPath();g.moveTo(fz(s*.62),fy(1.12));g.lineTo(fz(s*.98),fy(1.3));g.lineTo(fz(s*1.0),fy(1.06));g.quadraticCurveTo(fz(s*.8),fy(1.0),fz(s*.62),fy(1.12));g.fill();[[.72,1.115,.05],[.84,1.13,.068],[.955,1.175,.045]].forEach(([z,y,r])=>{g.fillStyle=rear?'#ff4a3c':'#fffbe6';g.beginPath();g.arc(fz(s*z),fy(y),r*FS,0,7);g.fill();g.lineWidth=5;g.strokeStyle='#0b1a2a';g.stroke()})}
    g.fillStyle='#fff';g.font=`900 ${.135*FS}px I`;g.textAlign='center';g.textBaseline='middle';g.fillText(num,fz(-.5),fy(.83));zetLogo(g,fz(.12),fy(.83),.2*FS);
    g.fillStyle='#12161c';g.beginPath();g.moveTo(fz(-.62),fy(.7));g.quadraticCurveTo(fz(0),fy(.655),fz(.62),fy(.7));g.quadraticCurveTo(fz(.66),fy(.6),fz(.5),fy(.54));g.quadraticCurveTo(fz(0),fy(.46),fz(-.5),fy(.54));g.quadraticCurveTo(fz(-.66),fy(.6),fz(-.62),fy(.7));g.fill();g.fillStyle='#17334f';g.fillRect(0,fy(.33),fw,.06*FS)});
  const xf=y=>y<.9?-.1+.1*Math.sin(cl((y-.28)/.62)*PI/2):-.62*Math.pow(cl((y-.95)/2.41),1.9);
  const rows=[[.28,1.02],[.36,1.13],[.6,1.15],[.95,1.15],[1.3,1.15],[1.7,1.15],[2.1,1.15],[2.5,1.15],[2.78,1.13],[3.0,1.05],[3.17,.9],[3.28,.68],[3.34,.4],[3.36,.001]].map(([y,hw])=>[y,hw,xf(y),-xf(y)]);
  const lf=loft({L,rows,nF:2.7,aF:.72,nR:2.7,aR:.72,y0:T_Y0,y1:T_Y1,W2:T_W});const sideR=side(true),sideL=side(false);const roofM=toon(0x5f7f9f);
  const body=mesh(lf.geo,[lit(front(false)),lit(front(true)),lit(sideR),lit(sideL),toon(0x2b72bd)]);const hull=new THREE.Mesh(lf.hull,outMat(6));body.add(hull);const g=G(body);
  g.add(mesh(rbox(L-1.6,.3,1.9,.05),toon(0x20252c),{x:-L/2,y:.22}));
  secs.forEach(([x0,ln],i)=>g.add(mesh(rbox(ln-1.6,.2,1.35,.08),toon(i===1?0xb9c4cd:0x4d92d8),{x:-x0-ln/2-(i===0?.5:i===mods-1?-.5:0),y:3.42,o:4})));
  {const p=G(),V=(x,y,z)=>new THREE.Vector3(x,y,z),bar=(a,b,r=.035)=>{const v=new THREE.Vector3().subVectors(b,a);const m=mesh(cyl(r,r,v.length(),8),toon(0x2a2e36));m.position.copy(a).addScaledVector(v,.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.clone().normalize());p.add(m)};p.position.set(-secs[1][0]-1.2,3.5,0);p.add(mesh(rbox(1.1,.12,1.0,.04),toon(0x6a727c),{y:.05,o:3}));bar(V(.45,.1,-.3),V(-.65,1.25,-.2));bar(V(.45,.1,.3),V(-.65,1.25,.2));bar(V(-.65,1.25,0),V(.2,2.55,0));bar(V(.2,2.58,-.7),V(.2,2.58,.7),.045);g.add(p)}
  for(const s of[-1,1]){const k=mesh(sph(.1,16,12),toon(novi?0xf1ead8:0x2c83db),{x:-1.0,y:2.62,z:s*1.2,o:3});k.scale.set(1.5,1,.8);g.add(k)}
  for(const q of[-.86,.86])beam(g,.08,novi?1.22:1.13,q);
  const dl=[];const intr=ctex(256,420,(q,w1,h1)=>{q.fillStyle='#fff0c9';q.fillRect(0,0,w1,h1);q.fillStyle='#d9c79a';q.fillRect(0,h1*.86,w1,h1*.14);q.fillStyle='#8fb6d6';q.fillRect(0,40,w1,120);q.fillStyle='#e9584a';rr(q,30,200,80,150,18);q.fill();rr(q,150,200,80,150,18);q.fill();q.fillStyle='#ffc61a';q.fillRect(w1/2-7,0,14,h1);q.fillRect(0,28,w1,12)});
  doors.forEach(([d,wd])=>{const x=-d-wd/2,hh=2.55-.4,q=G();q.position.set(x,.4+hh/2,T_W+.008);const it=mesh(new THREE.PlaneGeometry(wd,hh),flat(0xffffff,{map:intr}),{cast:false,recv:false});it.visible=false;q.add(it);const lv=[-1,1].map(sd=>{const pg=new THREE.PlaneGeometry(wd/2,hh),uv=pg.attributes.uv,xc=x+sd*wd/4;for(let i=0;i<uv.count;i++){const px=xc+(uv.getX(i)-.5)*wd/2,py=.4+uv.getY(i)*hh;uv.setXY(i,(px+L)/L,(py-T_Y0)/(T_Y1-T_Y0))}const m=mesh(pg,lit(sideR),{x:sd*wd/4,cast:false,recv:false});m.visible=false;q.add(m);return m});g.add(q);dl.push({it,lv,wd,x})});
  g.rotation.y=-PI/2;scene.add(g);g.userData={L,doors:dl,open(k){dl.forEach(o=>{const e=eio(k);o.it.visible=k>.001;o.lv.forEach((m,i)=>{m.visible=k>.001;m.position.x=(i?1:-1)*(o.wd/4+e*o.wd*.47);m.position.z=.012+Math.min(1,e*4)*.05})})},doorZ:i=>dl[i].x};return g}
export const placeZ=(v,z,x=0)=>v.position.set(x,0,z);          // z of the nose
// ZET city bus, same axes as the tram
export function bus({line='276',dest='DUMOVEC',num,load='some',seed=2,man=false,zglob=false,rijeka=false}={}){num??=man?(zglob?'3511':'373'):zglob?'527':'184';const L=zglob?18:12.1,Y0=.28,Y1=3.02,W2=1.27,S=300,w=Math.round(L*S),h=Math.round((Y1-Y0)*S),Y=y=>(Y1-y)*S,BL=rijeka?'#e8622a':'#2494e6',LOW=rijeka?'#c44d1c':'#1b6fb5',DOOR=rijeka?'#2b3946':'#1b6fb5',LC='#ffa62b',doors=zglob?[[.55,1.15],[5.2,1.25],[11.7,1.25],[15.8,1.25]]:[[.55,1.15],[5.2,1.25],[8.9,1.25]],wh=zglob?[2.6,8.2,14.4]:[2.6,8.0];
  const wheel=(g,x)=>{g.fillStyle='#10151c';g.beginPath();g.arc(x,Y(.48),.56*S,PI,0);g.lineTo(x+.56*S,h);g.lineTo(x-.56*S,h);g.fill()};
  const side=right=>ctex(w,h,g=>{const r=rnd(seed*13+(right?1:5)),X=d=>right?w-d*S:d*S;g.fillStyle=BL;g.fillRect(0,0,w,h);g.fillStyle=LOW;g.fillRect(0,Y(.6),w,h);if(rijeka){g.fillStyle='#f1dfae';g.fillRect(0,0,w,Y(2.76));g.fillRect(0,Y(1.18),w,.1*S)}g.fillStyle='#12161d';g.fillRect(0,Y(man?3.02:2.8),w,(man?1.96:1.66)*S);const e=glass(g,.2*S,Y(2.72),w-.4*S,1.5*S,.14*S);const n=load==='empty'?0:Math.round(L*(load==='full'?1.5:.58));for(let k=0;k<n;k++)pax(g,X(.9+(k+.2+r()*.6)/n*(L-1.8)),Y(1.86+r()*.1),.2*S,load==='full'?['sq','o','sad'][Math.floor(r()*3)]:'s',SHIRTS[Math.floor(r()*7)]);e();g.fillStyle='#10151c';for(let d=1.8;d<L-.6;d+=1.7)g.fillRect(X(d)-.035*S,Y(2.72),.07*S,1.5*S);
    if(right)doors.forEach(([d,wd])=>{const x=X(d+wd);g.fillStyle='#10151c';rr(g,x-.05*S,Y(2.8),(wd+.1)*S,2.4*S,10);g.fill();for(const q of[0,1]){g.fillStyle=DOOR;rr(g,x+(q*wd/2+.03)*S,Y(2.74),(wd/2-.06)*S,2.3*S,10);g.fill();g.fillStyle='#8fbfdc';rr(g,x+(q*wd/2+.1)*S,Y(2.62),(wd/2-.2)*S,1.95*S,10);g.fill()}});
    if(man){g.strokeStyle='#f3f5f2';g.lineWidth=.13*S;g.beginPath();g.moveTo(X(0),Y(2.95));g.lineTo(X(L),Y(2.95));g.moveTo(X(2.9),Y(2.95));g.lineTo(X(2.45),Y(2.5));g.lineTo(X(2.0),Y(1.2));g.stroke()}
    if(rijeka){g.fillStyle=BL;g.beginPath();for(const [d,y] of[[L-.5,2.76],[L-1.0,2.76],[L-2.1,1.1],[L-1.5,1.1]])g.lineTo(X(d),Y(y));g.fill()}wh.forEach(d=>wheel(g,X(d)));if(!rijeka)zetLogo(g,X(6.9),Y(.86),.4*S);g.fillStyle='#fff';g.font=`900 ${.24*S}px I`;g.textAlign='center';g.textBaseline='middle';g.fillText(num,X(4.2),Y(.86));g.fillStyle='#0a0e12';rr(g,X(right?3.9:2.1),Y(2.68),1.8*S,.3*S,8);g.fill();led(g,line+' '+dest,X(3.0),Y(2.53),.2*S,1.7*S,LC)});
  const fw=Math.round(2*W2*S),X=z=>(z+W2)*S,pic=(g,z,y)=>{g.fillStyle='#2b3f9e';g.strokeStyle='#fff';g.lineWidth=4;g.beginPath();g.arc(X(z),Y(y),.075*S,0,7);g.fill();g.stroke();g.fillStyle='#fff';g.lineWidth=5;g.beginPath();g.arc(X(z),Y(y+.043),4.5,0,7);g.fill();g.beginPath();g.moveTo(X(z)-8,Y(y+.005));g.lineTo(X(z)+8,Y(y+.005));g.moveTo(X(z),Y(y+.02));g.lineTo(X(z),Y(y-.015));g.lineTo(X(z)-6,Y(y-.055));g.moveTo(X(z),Y(y-.015));g.lineTo(X(z)+6,Y(y-.055));g.stroke()},pg=(g,c,pts)=>{g.fillStyle=c;g.beginPath();pts.forEach(([z,y],i)=>i?g.lineTo(X(z),Y(y)):g.moveTo(X(z),Y(y)));g.closePath();g.fill()};
  const front=rear=>ctex(fw,h,g=>{g.fillStyle=BL;g.fillRect(0,0,fw,h);g.textAlign='center';g.textBaseline='middle';if(man)pg(g,'#12161d',[[-1.16,3.02],[1.16,3.02],[1.2,1.3],[.8,1.0],[-.8,1.0],[-1.2,1.3]]);else{g.fillStyle='#12161d';rr(g,X(-1.14),Y(2.98),2.28*S,1.78*S,24);g.fill();if(rijeka){g.fillStyle='#f1dfae';g.fillRect(0,0,fw,.1*S);g.fillRect(X(-1.1),Y(1.16),2.2*S,.07*S)}}
    led(g,rear?line:line+'  '+dest,X(0),Y(2.73),.31*S,2.05*S,LC);const e=glass(g,X(-1.08),Y(2.46),2.16*S,1.2*S,.1*S);if(!rear){g.strokeStyle='#ffd21f';g.lineWidth=11;for(const z of[-.72,-.38,-.05]){g.beginPath();g.moveTo(X(z),Y(1.2));g.lineTo(X(z),Y(2.2));g.quadraticCurveTo(X(z),Y(2.4),X(z+.16),Y(2.46));g.stroke()}pax(g,X(.5),Y(1.86),.21*S,'s','#1d3f6e')}e();
    g.fillStyle='#fff';g.font=`900 ${.19*S}px I`;if(man){g.fillText(num,X(0),Y(1.13));zetLogo(g,X(.7),Y(1.14),.17*S);if(!rear)for(const z of[-.82,-.63])pic(g,z,1.13);pg(g,'#12161d',[[-.72,.84],[.72,.84],[.6,.5],[-.6,.5]]);g.strokeStyle='#dfe6ea';g.lineWidth=5;g.beginPath();g.moveTo(X(-.7),Y(.94));g.lineTo(X(-.2),Y(.9));g.lineTo(X(.2),Y(.9));g.lineTo(X(.7),Y(.94));g.stroke()}
    else{if(!rijeka)zetLogo(g,X(-.6),Y(.98),.2*S);g.fillText(num,X(.12),Y(.98));if(!rear)for(const z of[-.84,-.65,-.46])pic(g,z,.5)}
    for(const q of[-1,1]){pg(g,man||rijeka?'#12161d':'#12304a',[[q*1.2,1.02],[q*.8,.86],[q*.72,.64],[q*1.18,.7]]);pg(g,rear?'#ff4a3c':'#fffbe6',[[q*1.15,.95],[q*.88,.85],[q*.83,.72],[q*1.14,.75]])}g.fillStyle='#fff';rr(g,X(-.24),Y(.48),.48*S,.12*S,6);g.fill();g.fillStyle='#17171d';g.font=`800 ${.09*S}px I`;g.fillText(rijeka?'RI':'ZG',X(0),Y(.42));g.fillStyle=rijeka?'#23272c':'#12304a';g.fillRect(0,Y(.31),fw,h)});
  const g=G(),b=G();g.add(b);const bm=toon(new THREE.Color(BL)),bx=mesh(rbox(L,Y1-Y0,2*W2,.16),bm,{x:-L/2,y:(Y0+Y1)/2,o:6});b.add(bx,mesh(rbox(L-2.2,.22,1.7,.08),toon(rijeka?0xf1dfae:0xe9eef2),{x:-L/2,y:3.1,o:4}));
  const pl=(pw,tex,p,ry)=>{const m=mesh(new THREE.PlaneGeometry(pw,Y1-Y0-.06),lit(tex),{cast:false});m.position.set(...p);m.rotation.y=ry;b.add(m)};const cy=(Y0+Y1)/2;pl(L-.12,side(true),[-L/2,cy,W2+.006],0);pl(L-.12,side(false),[-L/2,cy,-W2-.006],PI);pl(2*W2-.12,front(false),[.006,cy,0],PI/2);pl(2*W2-.12,front(true),[-L-.006,cy,0],-PI/2);
  if(zglob)for(let k=0;k<9;k++)b.add(mesh(rbox(.13,Y1-Y0-(k%2?.1:.02),2*W2+(k%2?.04:.12),.04),toon(k%2?0x5b626c:0x8b929b),{x:-9.75-k*.13,y:(Y0+Y1)/2,o:k%8?0:4}));
  for(const q of[-1,1])beam(b,.06,.83,q);
  const wl=[];for(const d of wh)for(const s of[-1,1]){const q=G(mesh(cyl(.46,.46,.26,26).rotateX(PI/2),toon(0x1c1f26),{o:4}),mesh(cyl(.22,.22,.28,16).rotateX(PI/2),toon(0xcfd6dc)),mesh(rbox(.3,.06,.3,.02),toon(0x8b949c)));q.position.set(-d,.46,s*1.16);g.add(q);wl.push(q)}
  for(const s of[-1,1])b.add(mesh(rbox(.12,man?.72:.46,.2,.05),toon(man||rijeka?0x17171d:0x2494e6),{x:.2,y:man?2.35:2.15,z:s*1.45,o:3}));
  const dl=doors.map(([d,wd])=>{const x=-d-wd/2,it=mesh(new THREE.PlaneGeometry(wd,2.25),flat(0xffe9b8),{x,y:1.58,z:W2+.02,cast:false,recv:false});it.visible=false;b.add(it);const lv=[-1,1].map(()=>{const m=mesh(rbox(.1,2.25,.06,.02),toon(new THREE.Color(DOOR)),{x,y:1.58,z:W2+.05,o:3});m.visible=false;b.add(m);return m});return{it,lv,wd,x}});
  g.rotation.y=-PI/2;scene.add(g);g.userData={L,b,doors:dl,open(k){dl.forEach(o=>{const e=eio(k);o.it.visible=k>.001;o.it.scale.x=Math.max(.01,e);o.lv.forEach((m,i)=>{m.visible=k>.001;m.position.x=o.x+(i?1:-1)*e*o.wd*.52})})},roll(z){wl.forEach(q=>q.rotation.z=-z/.46)},doorZ:i=>dl[i].x};return g}

// ---------------------------------------------------------------- street
export const PLASTER=['#f2d7a0','#e9b98c','#d9c9b0','#f0c987','#c9d4b8','#e6a891','#f3e3c3','#b9c8d3'];
export const SHOPS=[['PEKARA','#c0392b'],['KAVA','#6b4226'],['KNJIGE','#2c5f8a'],['CVIJEĆE','#3f8f4f'],['LJEKARNA','#1f8f5f']];
export function facade(i){const r=rnd(i*91+3),base=PLASTER[i%PLASTER.length],fl=3+(i%2),shop=SHOPS[i%SHOPS.length];const w=900,fh=300,h=fl*fh+380;return{h:h/w*8,tex:ctex(w,h,g=>{g.fillStyle=base;g.fillRect(0,0,w,h);g.fillStyle='rgba(255,255,255,.55)';g.fillRect(0,0,w,34);g.fillRect(0,fl*fh+14,w,22);
  for(let j=0;j<fl;j++)for(let k=0;k<4;k++){const x=70+k*205,y=70+j*fh;g.fillStyle='#fffaf0';g.fillRect(x-14,y-14,158,218);const q=g.createLinearGradient(0,y,0,y+190);q.addColorStop(0,'#5d8299');q.addColorStop(1,'#a8cbdb');g.fillStyle=r()<(street.noc?.5:.22)?'#ffe5a0':street.noc?'#2a3a55':q;g.fillRect(x,y,130,190);g.fillStyle='#fffaf0';g.fillRect(x+60,y,10,190);g.fillRect(x,y+66,130,9);g.fillStyle='rgba(90,70,60,.35)';g.fillRect(x-22,y+204,174,12);if(r()<.3){g.fillStyle='#4b8f4f';g.fillRect(x-6,y+176,142,28);g.fillStyle='#e4572e';for(let n=0;n<5;n++){g.beginPath();g.arc(x+12+n*27,y+178,11,0,7);g.fill()}}}
  const y=fl*fh+50;g.fillStyle=shop[1];g.fillRect(40,y,w-80,86);g.fillStyle='#fff';g.font='900 62px I';g.textAlign='center';g.textBaseline='middle';g.fillText(shop[0],w/2,y+46);g.fillStyle='#33505f';g.fillRect(60,y+110,480,h-y-150);g.fillStyle='rgba(255,255,255,.2)';g.fillRect(90,y+110,70,h-y-150);g.fillStyle='#5a3b28';g.fillRect(610,y+110,200,h-y-110);g.fillStyle='#9fc3d3';g.fillRect(640,y+134,140,130)})}}
export function tree(x,z,s=1,cols=[0x6fb84f,0x86c95b,0x5aa347]){const g=G(mesh(cyl(.09*s,.14*s,2.4*s,12),toon(0x7a5638),{y:1.2*s,o:4}));[[0,3.2,0,1.05],[.65,2.75,.2,.72],[-.62,2.85,-.1,.76],[.1,3.95,-.1,.72],[-.1,2.8,.55,.66]].forEach(([a,b,c,r],i)=>g.add(mesh(new THREE.IcosahedronGeometry(r*s,2),toon(cols[i%3]),{x:a*s,y:b*s,z:c*s,o:5})));g.position.set(x,.12,z);scene.add(g);return g}
export const street={};
export async function buildStreet({sky='day',tracks=true,wet=false,line='5',stopName='KVATRIĆ',plates=['5','7','11'],leaves,rijeka=false}={}){const noc=street.noc=sky==='noc';setSky(sky);
  const asphalt=toon(wet?0x7f8b96:0x98a0a8),pave=toon(0xe6ddcd),far=new THREE.PlaneGeometry(200,260);const gr=mesh(far,toon(0xb9c0b4),{y:-.03,z:-60,cast:false});gr.rotation.x=-PI/2;scene.add(gr);
  const road=mesh(new THREE.PlaneGeometry(9.8,170),asphalt,{x:3.45,z:-60,cast:false});road.rotation.x=-PI/2;scene.add(road);
  const slab=(x0,x1,mat)=>{const m=mesh(new THREE.BoxGeometry(x1-x0,.16,170),mat,{x:(x0+x1)/2,y:.06,z:-60,cast:false});scene.add(m);return m};
  const pt=ctex(512,512,g=>{g.fillStyle='#e9e0d0';g.fillRect(0,0,512,512);g.strokeStyle='rgba(120,100,85,.38)';g.lineWidth=5;for(let j=0;j<4;j++)for(let i=0;i<4;i++){g.fillStyle=['#e9e0d0','#e3d9c7','#eee6d8'][(i*7+j*3)%3];const x=i*128+(j%2)*64;for(const q of[x,x-512]){g.fillRect(q,j*128,128,128);g.strokeRect(q,j*128,128,128)}}});pt.wrapS=pt.wrapT=THREE.RepeatWrapping;const pt1=pt.clone();pt1.repeat.set(3,85);pt1.needsUpdate=true;const pt2=pt.clone();pt2.repeat.set(1.6,85);pt2.needsUpdate=true;
  slab(-7.6,-1.62,toon(0xffffff,{map:pt1}));slab(8.35,11.4,toon(0xffffff,{map:pt2}));
  const bill=(tex,bw,bh,x,y,z)=>{const m=mesh(new THREE.PlaneGeometry(bw,bh),new THREE.MeshBasicMaterial({map:tex,transparent:true,fog:!rijeka,color:noc?0x3a4470:0xffffff}),{x,y,z,cast:false,recv:false});scene.add(m)};
  if(rijeka){// steep hills full of houses with Trsat castle, and the yellow City Tower with its clock
    bill(ctex(2048,768,g=>{const r=rnd(12),hill=(c,p)=>{g.fillStyle=c;g.beginPath();g.moveTo(0,768);p.forEach(q=>g.lineTo(...q));g.lineTo(2048,768);g.fill()};hill('#a9c3cf',[[0,300],[300,150],[560,60],[800,140],[1100,240],[1500,170],[2048,260]]);hill('#86b39a',[[0,420],[400,330],[800,370],[1020,215],[1290,195],[1600,300],[2048,380]]);
      for(let i=0;i<150;i++){const x=r()*2048,y=430+r()*300,w1=22+r()*20;g.fillStyle=['#f3e3c3','#efd0a4','#fff6e6','#e9b98c'][i%4];g.fillRect(x,y,w1,24);g.fillStyle='#c4603f';g.beginPath();g.moveTo(x-4,y);g.lineTo(x+w1/2,y-15);g.lineTo(x+w1+4,y);g.fill()}
      g.fillStyle='#cfc4b2';g.strokeStyle='#6d6258';g.lineWidth=4;for(const [x,y,w1,h1] of[[1090,125,46,86],[1136,155,90,50],[1226,100,54,110]]){g.fillRect(x,y,w1,h1);g.strokeRect(x,y,w1,h1);for(let k=0;k*16<w1-6;k++)g.fillRect(x+k*16,y-9,9,9)}}),150,56,0,24,-140);
    bill(ctex(700,1024,g=>{g.lineJoin='round';g.strokeStyle='#6d6258';g.lineWidth=7;const box=(c,x,y,w1,h1)=>{g.fillStyle=c;g.fillRect(x,y,w1,h1);g.strokeRect(x,y,w1,h1)};box('#f2c95c',190,520,320,504);box('#fff1cf',176,500,348,26);box('#f2c95c',235,270,230,230);box('#fff1cf',222,250,256,24);box('#f2c95c',285,150,130,100);
      g.fillStyle='#7fa596';g.beginPath();g.moveTo(275,150);g.quadraticCurveTo(285,60,350,52);g.quadraticCurveTo(415,60,425,150);g.closePath();g.fill();g.stroke();g.beginPath();g.moveTo(350,52);g.lineTo(350,10);g.stroke();
      g.fillStyle='#fff';g.beginPath();g.arc(350,384,82,0,7);g.fill();g.stroke();g.fillStyle='#17171d';for(let k=0;k<12;k++){const q=k*PI/6;g.beginPath();g.arc(350+Math.cos(q)*64,384+Math.sin(q)*64,5,0,7);g.fill()}g.lineWidth=10;g.strokeStyle='#17171d';g.beginPath();g.moveTo(350,330);g.lineTo(350,384);g.lineTo(392,402);g.stroke();
      g.fillStyle='#5a3b28';rr(g,285,760,130,264,65);g.fill();g.fillStyle='#7d8b92';for(const x of[225,425]){rr(g,x,580,50,110,20);g.fill()}}),17,25,-3.4,11.5,-105);
  }else{bill(ctex(2048,512,g=>{g.fillStyle='#8fbfae';g.beginPath();g.moveTo(0,512);g.lineTo(0,330);g.bezierCurveTo(300,250,520,120,900,150);g.bezierCurveTo(1200,60,1500,230,2048,300);g.lineTo(2048,512);g.fill();g.fillStyle='#78ad9b';g.beginPath();g.moveTo(0,512);g.lineTo(0,430);g.bezierCurveTo(400,330,700,300,1100,330);g.bezierCurveTo(1500,280,1800,380,2048,400);g.lineTo(2048,512);g.fill();g.strokeStyle='#e8605a';g.lineWidth=7;g.beginPath();g.moveTo(1100,130);g.lineTo(1100,30);g.stroke()}),150,30,0,13,-140);
  bill(ctex(700,1024,g=>{g.lineJoin='round';const col='#d9cfc0';for(const x of[190,510]){g.fillStyle=col;g.strokeStyle='#6d6258';g.lineWidth=7;g.fillRect(x-70,420,140,604);g.strokeRect(x-70,420,140,604);g.fillStyle='#b9c2b6';g.beginPath();g.moveTo(x-74,420);g.lineTo(x,40);g.lineTo(x+74,420);g.closePath();g.fill();g.stroke();g.fillStyle='#7d8b92';for(let k=0;k<3;k++){rr(g,x-22,470+k*170,44,110,22);g.fill()}}g.fillStyle=col;g.fillRect(260,640,180,384);g.strokeRect(260,640,180,384);g.beginPath();g.moveTo(256,640);g.lineTo(350,520);g.lineTo(444,640);g.closePath();g.fill();g.stroke()}),15,22,-3.5,10,-105);}
  for(let i=0;i<9;i++){const f=facade(i),z=1-i*8.4;for(const [x,ry,q] of[[-7.7,PI/2,i],[11.5,-PI/2,i+4]]){const F=q===i?f:facade(q),b=mesh(new THREE.BoxGeometry(8.3,F.h,6),[0,1,2,3,4,5].map(k=>k===4?lit(F.tex,.2):toon(new THREE.Color(PLASTER[q%8]))),{x:x-Math.sign(-x)*-0+(x<0?-3:3),y:F.h/2+.12,z:z-4,o:5});b.rotation.y=ry;scene.add(b);const rf=mesh(new THREE.CylinderGeometry(.01,4.4,1.9,4,1),toon(0xb5563c),{x:b.position.x,y:F.h+1.05,z:z-4,o:5});rf.rotation.y=PI/4;rf.scale.set(1.0,1,1.34);scene.add(rf)}}
  if(tracks)for(const x of[-.72,.72,2.38,3.82]){const m=mesh(new THREE.BoxGeometry(.09,.03,170),toon(0x5f6872),{x,y:.005,z:-60,cast:false});scene.add(m)}
  for(let z=6;z>-100;z-=5)scene.add(mesh(new THREE.BoxGeometry(.13,.012,2.3),flat(0xf4f4f4),{x:5.6,y:.0,z,cast:false}));
  // clouds
  const cm=flat(0xffffff,{fog:false});street.clouds=[];for(const [x,y,zz,s] of[[-22,36,-120,3.2],[16,44,-130,4],[34,31,-125,2.6],[-2,52,-140,3]]){const c=G();[[0,0,1.6],[1.7,-.3,1.15],[-1.7,-.35,1.2],[.8,.7,1.1],[-.8,.5,1]].forEach(([a,b,r])=>{const m=mesh(sph(r*s,16,12),cm,{x:a*s,y:b*s,cast:false,recv:false});m.scale.z=.3;c.add(m)});c.position.set(x,y,zz);c.visible=!noc;scene.add(c);street.clouds.push(c)}
  // overhead line
  const pole=toon(0x4d5a55),wire=flat(0x2b2f36);if(tracks){for(let zz=5;zz>-110;zz-=24){for(const x of[-6.9,8.7]){scene.add(mesh(cyl(.07,.1,7.4,12),pole,{x,y:3.7,z:zz-6,o:3}));const lampA=mesh(rbox(1.0,.07,.07,.03),pole,{x:x+(x<0?.5:-.5),y:7.2,z:zz-6});scene.add(lampA);scene.add(mesh(sph(noc?.27:.2,14,10),(noc?flat:toon)(noc?0xffdf94:0xfff6d8),{x:x+(x<0?1:-1),y:7.02,z:zz-6,o:3}))}const w1=mesh(cyl(.014,.014,15.6,6),wire,{x:.9,y:6.2,z:zz-6,cast:false});w1.rotation.z=PI/2;scene.add(w1)}for(const x of[0,3.1]){const c=mesh(cyl(.013,.013,170,6),wire,{x,y:6.05,z:-60,cast:false});c.rotation.x=PI/2;scene.add(c)}}
  if(noc)for(const [x,z,i] of[[-5.4,5,30],[-5.4,-9,42],[7,-3,32]]){const l=new THREE.PointLight(0xffc46b,i,26,1.7);l.position.set(x,6.2,z);scene.add(l)}
  for(const zz of[-13,-27,-41,-57,-75])tree(-6.1,zz,1.05,leaves);for(const zz of[4,-10,-25,-40,-58,-78])tree(9.2,zz,1,leaves);
  // ZET stop pole (yellow/blue stripes, white plates)
  const sp=G();const pc=rijeka?[0xf7f3ea,0xe8622a]:[0xf6cf2f,0x2c7fd0];for(let k=0;k<9;k++)sp.add(mesh(cyl(.05,.05,.3,14),toon(pc[k%2]),{y:.15+k*.3,z:-.09}));const plate=(w1,h1,y,draw)=>{const t=ctex(400,Math.round(400*h1/w1),draw);const m=mesh(rbox(w1,h1,.05,.02),toon(0xf7f9fa),{y,o:4});m.add(mesh(new THREE.PlaneGeometry(w1*.95,h1*.93),flat(0xffffff,{map:t}),{z:.028,cast:false,recv:false}));sp.add(m)};
  plate(.72,.5,2.78,(g,w1,h1)=>{g.fillStyle='#fff';g.fillRect(0,0,w1,h1);g.fillStyle='#16365c';rr(g,95,tracks?70:62,210,120,26);g.fill();g.fillStyle='#fff';for(let k=0;k<4;k++)g.fillRect(116+k*44,92,34,44);g.fillStyle='#16365c';for(const x of[145,255]){g.beginPath();g.arc(x,200,17,0,7);g.fill()}if(tracks){g.lineWidth=9;g.strokeStyle='#16365c';g.beginPath();g.moveTo(170,70);g.lineTo(200,38);g.lineTo(230,70);g.moveTo(165,36);g.lineTo(235,36);g.stroke()}});
  plate(1.0,.3,2.34,(g,w1,h1)=>{g.fillStyle='#fff';g.fillRect(0,0,w1,h1);g.fillStyle='#16365c';g.font='900 58px I';g.textAlign='center';g.textBaseline='middle';g.fillText(stopName,w1/2,h1/2+4,w1-30)});
  plate(.72,.3,2.0,(g,w1,h1)=>{g.fillStyle='#fff';g.fillRect(0,0,w1,h1);const n=plates.length,c=Math.min(84,(w1-30)/n-8);plates.forEach((p,i)=>{const x=w1/2+(i-(n-1)/2)*(c+10);g.fillStyle=rijeka?'#e8622a':ZET;rr(g,x-c/2,h1/2-c/2,c,c,14);g.fill();g.fillStyle='#fff';g.font=`900 ${c*(p.length>2?.44:.62)}px I`;g.textAlign='center';g.textBaseline='middle';g.fillText(p,x,h1/2+3)})});
  sp.position.set(-1.95,.14,1.6);scene.add(sp);street.pole=sp;
  // glass shelter with a bench
  const sh=G(),fr=toon(0x33526e),gl=new THREE.MeshBasicMaterial({color:0xbfe3f2,transparent:true,opacity:.32,depthWrite:false});for(const z of[-2,2])for(const x of[-.75,.7])sh.add(mesh(rbox(.08,2.6,.08,.02),fr,{x,y:1.3,z,o:3}));sh.add(mesh(rbox(1.75,.12,4.3,.05),toon(0x2c6fae),{y:2.62,o:5}));const bk=mesh(new THREE.PlaneGeometry(3.9,1.9),gl,{x:-.72,y:1.45,cast:false,recv:false});bk.rotation.y=PI/2;sh.add(bk);sh.add(mesh(rbox(.42,.08,3.0,.03),toon(0xb97a45),{x:-.45,y:.5,o:4}));for(const z of[-1.2,1.2])sh.add(mesh(rbox(.3,.46,.07,.02),fr,{x:-.45,y:.24,z}));sh.position.set(-5.6,.14,-4.2);scene.add(sh);street.shelter=sh;return street}
export const slide=(t,a,b,z0,z1)=>t<a?z0:t>=b?z1:lerp(z0,z1,1-Math.pow(1-(t-a)/(b-a),2.1));
export const leave=(t,a,z0,acc=3.4)=>t<a?z0:z0+acc*(t-a)*(t-a);
export function path(pts,t){if(t<=pts[0][0])return{x:pts[0][1],z:pts[0][2],ry:null,moving:false};for(let i=0;i<pts.length-1;i++){const a=pts[i],b=pts[i+1];if(t<b[0]){const u=(t-a[0])/(b[0]-a[0]),d=Math.hypot(b[1]-a[1],b[2]-a[2]);return{x:lerp(a[1],b[1],u),z:lerp(a[2],b[2],u),ry:d>.02?Math.atan2(b[1]-a[1],b[2]-a[2]):null,moving:d>.02}}}const e=pts[pts.length-1];return{x:e[1],z:e[2],ry:null,moving:false,done:true}}
export function bench(x,z,ry=0){const g=G(mesh(rbox(1.7,.08,.5,.03),toon(0xb97a45),{y:.43,o:5}),mesh(rbox(1.7,.34,.07,.03),toon(0xb97a45),{y:.78,z:-.26,o:5}));for(const s of[-.7,.7])g.add(mesh(rbox(.08,.44,.44,.02),toon(0x3b4650),{x:s,y:.2,o:3}),mesh(rbox(.07,.6,.06,.02),toon(0x3b4650),{x:s,y:.68,z:-.3}));put(g,x,.14,z,ry);scene.add(g);return g}
export function burek(hand){const g=G();const mk=n=>{const s=new THREE.Shape();s.moveTo(0,-.02);s.lineTo(.17,.27);if(n>0)s.absarc(.11,.31,.07,-.5,-2.6,true);s.lineTo(n>1?-.02:.0,n>1?.2:.33);if(n>1)s.absarc(-.09,.25,.075,.3,-2.4,true);s.lineTo(-.17,.27);s.closePath();const e=new THREE.ExtrudeGeometry(s,{depth:.08,bevelEnabled:true,bevelSize:.012,bevelThickness:.012,bevelSegments:2});e.translate(0,0,-.04);const m=mesh(e,toon(0xe7a53a),{o:4});for(let i=0;i<4;i++)m.add(mesh(sph(.017,8,6),toon(0xb86f1e),{x:(i%2-.5)*.09,y:.1+i*.035,z:.055,cast:false}));return m};const v=[0,1,2].map(mk);v.forEach(m=>g.add(m));g.add(mesh(rbox(.2,.16,.13,.02),toon(0xffffff),{y:.03,o:3}));g.position.set(0,-.02,.06);hand.add(g);const q1=new THREE.Quaternion(),up=new THREE.Quaternion();return(n,roll=0,k=1.25)=>{g.visible=n>=0;v.forEach((m,i)=>m.visible=i===Math.min(2,n));hand.updateWorldMatrix(true,false);hand.getWorldQuaternion(q1);up.setFromEuler(new THREE.Euler(0,.25,roll));g.quaternion.copy(q1.invert().multiply(up));g.scale.setScalar(k)}}

// ---------------------------------------------------------------- overlay
const root=document.getElementById('wrap');root.prepend(renderer.domElement);
export const dom=(cls,html='',css='')=>{const e=document.createElement('div');e.className=cls;e.innerHTML=html;e.style.cssText=css;root.appendChild(e);return e};
const capEl=dom('cap');
// chunk words into short two-line captions with the spoken word highlighted
export function buildCaps(lines){const out=[];for(const L of lines){let cur=[],n=0;const push=()=>{if(cur.length)out.push({w:cur,L});cur=[];n=0};L.words.forEach((w,i)=>{cur.push(w);n+=w[0].length+1;let rest=0;if(!/[.?!:,]$/.test(w[0]))for(let k=i+1;k<L.words.length;k++){rest+=L.words[k][0].length+1;if(/[.?!:,]$/.test(L.words[k][0]))break}if((n>=(L.max||17)&&!(rest&&rest<=9&&n+rest<=28))||/[.?!:]$/.test(w[0])||(w[0].endsWith(',')&&n>8))push()});push()}for(let i=0;i<out.length;i++){const c=out[i];c.t0=c.w[0][1]-.04;const e=c.w[c.w.length-1][2];c.t1=i+1<out.length?Math.min(out[i+1].w[0][1]-.04,e+.7):e+.6}if(out[0])out[0].t0=-.3;return out}
export function drawCaps(C,t,o={}){const c=C.find(c=>t>=c.t0&&t<c.t1);if(!c||o.hide){capEl.style.visibility='hidden';return}capEl.style.visibility='visible';const pop=.86+.14*eb((t-c.t0)/.16);const L=c.L;capEl.style.top=(L.top??o.top??250)+'px';
  let lines=[[]],n=0;c.w.forEach(w=>{if(n+w[0].length>14&&lines[lines.length-1].length){lines.push([]);n=0}lines[lines.length-1].push(w);n+=w[0].length+1});
  const col=L.col||'#ffd92e';capEl.innerHTML=lines.map(l=>'<div>'+l.map(w=>{const a=t>=w[1]-.03&&t<w[2]+.08;return `<span style="color:${a?col:'#fff'};transform:scale(${a?1.07:1})">${w[0].replace(/[.:]$/,'')}</span>`}).join(' ')+'</div>').join('');capEl.style.transform=`scale(${pop})`}
const br=dom('brand','<img src="/icon.png"><div><b>Transitly</b><i>transitly.eu</i></div><small>Neslužbena aplikacija</small>');
export function drawBrand(t,a){const on=t>=a;br.style.visibility=on?'visible':'hidden';if(on){const k=eb((t-a)/.45);br.style.transform=`translateY(${(1-eo((t-a)/.35))*260}px) scale(${.8+.2*k})`;br.style.opacity=cl((t-a)/.12)}}
export function label(html,cls='tag'){const e=dom(cls,html);e.style.visibility='hidden';return(t,a,b,x,y,r=0,html2)=>{const v=t>=a&&t<b;e.style.visibility=v?'visible':'hidden';if(!v)return;if(html2!==undefined&&e.innerHTML!==html2)e.innerHTML=html2;const k=eb((t-a)/.3)*(1-ei((t-b+.14)/.14));e.style.left=x+'px';e.style.top=y+'px';e.style.transform=`translate(-50%,-50%) rotate(${r}deg) scale(${Math.max(0,k)})`}}
const fl=dom('flash');export function flash(a){fl.style.opacity=a;fl.style.visibility=a>0?'visible':'hidden'}
export function render(){renderer.setScissorTest(false);renderer.setViewport(0,0,W,H);renderer.clear();renderer.render(scene,camera)}

export function project(v){const p=v.clone().project(camera);return[(p.x*.5+.5)*W,(-p.y*.5+.5)*H]}
export function runCam(shots,t){let i=0;while(i<shots.length-1&&t>=shots[i+1].t)i++;const s=shots[i],e=i+1<shots.length?shots[i+1].t:DUR,u=s.ease?s.ease((t-s.t)/(e-s.t)):(t-s.t)/(e-s.t);const P=s.p.map((v,k)=>lerp(v,(s.p2||s.p)[k],u)),L=s.l.map((v,k)=>lerp(v,(s.l2||s.l)[k],u));P[0]+=Math.sin(t*1.7)*.012;P[1]+=Math.sin(t*2.3)*.01;let sx=0,sy=0;if(s.shake){const k=s.shake(t);sx=Math.sin(t*71)*k;sy=Math.cos(t*83)*k}camera.position.set(P[0]+sx,P[1]+sy,P[2]);camera.lookAt(L[0],L[1],L[2]);camera.fov=lerp(s.f,s.f2??s.f,u);camera.aspect=W/H;camera.updateProjectionMatrix();focusSun(L[0],(L[2]+P[2]*.25));return i}
export const env=(L,t)=>{const k=Math.floor((t-L.t)*30);return k>=0&&k<L.env.length?L.env[k]:0};
// big phone playing captured app frames. clips = [{t0,dir,n,from,tap:[x,y,sec],zoom:[x,y,k,sec,dur]}], x/y are 0..1 of the screen
const bmp={};const frame=async u=>bmp[u]??=createImageBitmap(await (await fetch(u)).blob());
// a captured clip over the whole picture, under the captions; the tall screen is cropped to 9:16
export function buildFull(){const cv=document.createElement('canvas');cv.width=W;cv.height=H;renderer.domElement.after(cv);const g=cv.getContext('2d');return async(t,a,b,c)=>{const on=t>=a&&t<b;cv.style.visibility=on?'visible':'hidden';if(!on)return;const im=await frame(`/work/${c.dir}/${String((c.from||0)+cl(Math.floor((t-c.t0)*30+.001),0,c.n-1)+1).padStart(4,'0')}.jpg`),k=Math.max(W/im.width,H/im.height);g.drawImage(im,(W-im.width*k)/2,(H-im.height*k)*.4,im.width*k,im.height*k)}}
export function buildRecPhone(aw=430,ah=932){const g=new THREE.Group(),PW=.8,PHh=PW*ah/aw;camera.add(g);const body=mesh(rbox(PW+.075,PHh+.075,.09,.09),flat(0x1b2029,{fog:false}),{cast:false,recv:false});body.add(new THREE.Mesh(body.geometry,outMat(9)));g.add(body);const cv=document.createElement('canvas');cv.width=aw*2;cv.height=ah*2;const cx=cv.getContext('2d'),tx=new THREE.CanvasTexture(cv);tx.colorSpace=THREE.SRGBColorSpace;tx.anisotropy=8;
  const s=mesh(new THREE.PlaneGeometry(PW,PHh),new THREE.MeshBasicMaterial({map:tx,transparent:true,fog:false}),{z:.047,cast:false,recv:false});g.add(s);g.traverse(o=>{if(o.isMesh){o.renderOrder=20;o.frustumCulled=false}});s.renderOrder=21;g.visible=false;
  g.userData.set=async(t,a,b,R,{x=0,y=-.3,k=1,ry=-.05}={})=>{const vis=t>=a&&t<b;g.visible=vis;if(!vis)return;let c=R[0];for(const q of R)if(t>=q.t0-.001)c=q;const u=t-c.t0,i=(c.from||0)+cl(Math.floor(u*30+.001),0,c.n-1),im=await frame(`/work/${c.dir}/${String(i+1).padStart(4,'0')}.jpg`);
    let z=1,ox=0,oy=0;if(c.zoom){z=lerp(1,c.zoom[2],eio((u-c.zoom[3])/c.zoom[4]));ox=cl(c.zoom[0]-.5/z,0,1-1/z);oy=cl(c.zoom[1]-.5/z,0,1-1/z)}
    cx.save();cx.clearRect(0,0,cv.width,cv.height);cx.beginPath();cx.roundRect(0,0,cv.width,cv.height,84);cx.clip();cx.drawImage(im,ox*im.width,oy*im.height,im.width/z,im.height/z,0,0,cv.width,cv.height);
    if(c.tap){const q=(u-c.tap[2]+.18)/.6;if(q>0&&q<1){const px=(c.tap[0]-ox)*z*cv.width,py=(c.tap[1]-oy)*z*cv.height;cx.globalAlpha=1-q;cx.lineWidth=14;cx.strokeStyle='#ffd23f';cx.beginPath();cx.arc(px,py,30+90*eo(q),0,7);cx.stroke();cx.fillStyle='rgba(255,210,63,.55)';cx.beginPath();cx.arc(px,py,34,0,7);cx.fill()}}cx.restore();tx.needsUpdate=true;
    const e=eb((t-a)/.45),o=ei((t-(b-.28))/.28),f=Math.tan(camera.fov*PI/360)/Math.tan(21*PI/180);g.scale.setScalar(k*f*Math.max(.001,.6+.4*e));g.position.set(x*f*.735,(y+(1-eo((t-a)/.4))*-1.7-o*2)*f*1.3,-3.4);g.rotation.set(-.04,ry+Math.sin(t*1.6)*.04+(1-eo((t-a)/.5))*.9,Math.sin(t*1.1)*.012)};return g}
