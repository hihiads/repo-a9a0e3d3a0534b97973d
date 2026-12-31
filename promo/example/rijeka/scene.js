// Zagrepčanin u Rijeci čeka tramvaj; nema tramvaja, ima Autotrolej i galeba koji krade burek
import * as E from '/web/engine.js';import * as Q from '/web/props.js';
const {seg,on,lerp,eo,eio,eb,cl,POSE,track,THREE,G,mesh,toon,flat,rbox,cyl,ctex,scene,PI}=E;
const {lines:L,ev:K,clips:R}=E.DATA,C=E.buildCaps(L),H=.14,V={line:'2',dest:'SRDOČI',num:'761',stop:'FIUMARA A',plates:['1','2','7']};
await E.buildStreet({sky:'day',tracks:false,rijeka:true,stopName:V.stop,plates:V.plates});
const D=E.stick({hair:'tuft',shirt:0x2c83db,pack:0x1f4e8c,seed:4}),B=E.stick({hair:'bun',hairCol:0xdfe1ea,shirt:0x2a9d8f,skirt:0x264653,scarf:0xe8622a,scale:.93,seed:5,cane:1,face:{glasses:'#8a3b2e',wrinkle:1}}),P=E.pigeon({scale:.9,seed:2,tie:0x2c83db}),U=E.pigeon({scale:1.5,gull:true,seed:1}),U2=E.pigeon({scale:1.1,gull:true,seed:6});
const bk=E.burek(D.userData.aR.e),beak=G();beak.position.set(0,-.36,.25);U.traverse(o=>o.castShadow=false);U.userData.hd.add(beak);const bk2=E.burek(beak);
// suitcase from Zagreb, the pigeon rides on it
const sc=G(mesh(rbox(.62,.78,.3,.07),toon(0xd64545),{y:.5,o:5}),mesh(rbox(.3,.05,.05,.02),toon(0x2b3038),{y:1.02,z:-.08,o:3}));for(const x of[-.2,.2])sc.add(mesh(cyl(.06,.06,.08,14).rotateZ(PI/2),toon(0x2b3038),{x,y:.07,o:3}));for(const x of[-.12,.12])sc.add(mesh(cyl(.014,.014,.16,8),toon(0x2b3038),{x,y:.94,z:-.08}));
sc.add(mesh(new THREE.PlaneGeometry(.4,.4),flat(0xffffff,{transparent:true,map:ctex(256,256,c=>{c.fillStyle='#fff';c.beginPath();c.arc(128,128,122,0,7);c.fill();c.fillStyle='#2c83db';c.font='900 130px I';c.textAlign='center';c.textBaseline='middle';c.fillText('ZG',128,138)})}),{y:.5,z:.156,cast:false,recv:false}));scene.add(sc);
const v=E.bus({line:V.line,dest:V.dest,num:V.num,rijeka:true,seed:7}),ph=E.buildRecPhone(),full=E.buildFull(),note=E.dom('note','Podaci: Autotrolej, Transitous (CC BY 4.0)<br>Karta: © OpenStreetMap, OpenMapTiles, OpenFreeMap,<br>Overture Maps, Microsoft (ODbL), Meta/WRI CHMv2'),tg=E.label(''),N=2.6,PT=[-1.95,3.17,1.6],HAND=[-2.4,1.35,1.7],ROOF=[-.75,3.22,1.7];
window.setTime=async t=>{const fin=t>=K.out,mid=t>=K.phone&&!fin,st=t>=K.steal;
  // the visitor from Zagreb
  const dx=-2.75,hold={kR:[.32,.1,.36,1]};E.put(D,dx,H,1.0,t<K.baka+.3?.7:fin?.35:-.45);
  E.setPose(D,t<K.baka+.3?{...POSE.gaze(t),aL:[0,.2,.2,0],kL:[-.19,1.02,.34,1],...hold,lean:.2+.04*Math.sin(t*3)}:t<K.nema+.9?{...POSE.stand(t),...hold,hp:-.05,hr:.1*Math.sin(t*3)}:t<K.phone?{...POSE.drip(t),...hold}:mid?{...POSE.stand(t),...hold,hp:.2,lean:.08}:!st?{...POSE.stand(t),kR:[.42,.5,.3,1],aL:[.2,1.9+.5*Math.sin(t*9),.5,0],y:.07*Math.abs(Math.sin(t*8))}:t<K.steal+1.5?{...POSE.stand(t),kL:[-.36,.93,.12,1],kR:[.42,.98,.25,1],lean:-.05}:POSE.drip(t));
  E.setFace(D,track([[0,'hope',{px:.6}],[K.baka+.3,'neutral',{px:-.5}],[K.nema+.7,'shock',{px:-.4}],[K.nema+1.3,'sad'],[K.phone,'shock',{px:-.4}],[K.out,'shock',{px:.6}],[K.arr+.7,'joy'],[K.steal,'shock',{px:.6}],[K.steal+1.35,'cry']],t),t,{talk:Math.max(...[0,5,6].map(i=>E.env(L[i],t)))});
  bk(st?-1:0,.05,1.5);bk2(st?0:-1,.1,1.0);
  // the local granny
  const bi=eo(seg(t,K.baka-.35,K.baka+.25)),sx=-3.75;B.visible=t>=K.baka-.4;E.put(B,lerp(-6.9,-4.75,bi),H,.75,fin?.3:.55);
  E.setPose(B,bi<1?POSE.walk(t,14,.4):on(t,K.nema,K.phone)?{...POSE.shrug(t),kR:[0,0,0,0]}:mid?POSE.phone(t):st&&t>K.steal+1.2?{...POSE.stand(t),aL:[.2,2.2+.2*Math.sin(t*9),.3,0],hp:-.05}:POSE.stand(t));
  E.setFace(B,track([[0,'sus',{px:.6}],[K.nema,'smug',{px:.5}],[K.phone,'smug',{py:.3}],[K.out,'happy',{px:.4}],[K.steal+.3,'joy']],t),t,{talk:Math.max(...[1,2,7].map(i=>E.env(L[i],t)))});
  sc.position.set(sx,H,1.7);sc.rotation.y=.2;E.put(P,sx,H+.9,1.7,t<K.baka?.8:t<K.phone?-.3:.5);E.setPigeon(P,st?'spread':'stand',t,{lid:t>K.nema+.7&&t<K.phone?.02:.2,ps:t>K.nema+.7&&t<K.phone||st?.6:1,hx:t<K.baka?.3*Math.sin(t*3):0,open:t>K.nema+.7&&t<K.phone||st?.9:0,amt:.8});
  // the seagull has had its eye on the burek from the first frame
  const laugh=on(t,K.nema+1.2,K.phone+.1),a=K.steal-.42,b=K.steal+1.15;
  if(t<a){E.put(U,...PT,-.55);E.setPigeon(U,'stand',t,{lid:laugh?.7:.32,brow:!laugh,ba:-.5,hp:laugh?-.55:.5,px:-.4,py:-.5,open:laugh?.5+.5*Math.sin(t*24):0,hr:laugh?.15*Math.sin(t*12):.12})}
  else if(t<K.steal)E.flyPath(U,t,a,K.steal,PT,[-2.0,2.4,3.0],HAND,{open:1});
  else if(t<b)E.flyPath(U,t,K.steal,b,HAND,[-4.4,6.4,3.6],ROOF);
  else{E.put(U,...ROOF,-.25);E.setPigeon(U,t<b+.35?'spread':'stand',t,{lid:.45,hx:.25*Math.sin(t*2.4),amt:1})}
  E.put(U2,-6.3,H,-1.6,.9);E.setPigeon(U2,'stand',t,{hx:Math.sin(t*1.7)*.6});
  const z=E.slide(t,K.arr-1.1,K.arr+.6,-55,N);E.placeZ(v,z);v.visible=t>K.arr-1.1;v.userData.open(seg(t,K.arr+.8,K.arr+1.1));
  E.runCam([{t:0,p:[-2.8,2.7,12.6],p2:[-2.85,2.6,12.1],l:[-3.0,2.75,0],f:44},{t:K.baka-.3,p:[-3.3,2.4,11.7],p2:[-3.3,2.35,11.3],l:[-3.35,2.75,0],f:43},{t:K.nema,p:[-3.25,2.35,11.1],p2:[-3.2,2.4,11.5],l:[-3.25,2.75,0],f:44},{t:K.phone,p:[-3.4,2.2,9.6],p2:[-3.4,2.2,9.3],l:[-3.5,1.8,-1],f:42},{t:K.out,p:[-2.15,2.6,14.4],p2:[-2.15,2.55,13.8],l:[-2.3,2.75,-1],f:46}],t);
  tg(t,K.full+.15,K.out-.1,540,1330,-4,'NOVO: RIJEKA U 3D');
  await ph.userData.set(t,K.phone,K.full,R.slice(0,1),{x:0,y:-.03,k:1.3,ry:-.05});await full(t,K.full,K.out,R[1]);note.style.top='1440px';note.style.visibility=on(t,K.full,K.out)?'visible':'hidden';
  E.flash([K.phone,K.full,K.out].some(q=>on(t,q,q+.04))?.45:0);E.drawCaps(C,t,{top:mid?150:200});E.drawBrand(t,K.brand);E.render()};await window.setTime(0);
