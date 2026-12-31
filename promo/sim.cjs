// Made-up traffic for capture.cjs: node capture.cjs <slug> <name> '<steps>' zet|autotrolej|hzpp
// The real app draws it, but only inside our own browser and at noon. Every picture made with it must say "SIMULIRANI PRIKAZ".
const BASE='https://transitly.eu/api/',AT=Date.parse('2026-12-31T12:00:00+01:00'),PACE=8.5;
const M=(a,b)=>Math.hypot((a[0]-b[0])*111320,(a[1]-b[1])*111320*Math.cos(a[0]*Math.PI/180));
const line=c=>{const arc=[0];for(let i=1;i<c.length;i++)arc.push(arc[i-1]+M(c[i-1],c[i]));const len=arc[arc.length-1];
 return{len,at(s){s=((s%len)+len)%len;let i=1;while(i<c.length-1&&arc[i]<s)i++;const f=(s-arc[i-1])/(arc[i]-arc[i-1]||1);return[c[i-1][0]+(c[i][0]-c[i-1][0])*f,c[i-1][1]+(c[i][1]-c[i-1][1])*f]},
  near(p){let b=0,d=1e9;for(let i=0;i<c.length;i++){const q=M(p,c[i]);if(q<d){d=q;b=i}}return{arc:arc[b],off:d}}}};
const turn=(l,s)=>{const a=l.at(s),b=l.at(s+8);return Math.atan2((b[1]-a[1])*Math.cos(a[0]*Math.PI/180),b[0]-a[0])};

async function city(get,{id,kind,hero,numbers,own}){
 const [{shapes},{stops},{routes}]=await Promise.all([get(`shapes/${id}`),get(`stops/${id}`),get(`routes/${id}`)]),type=new Map(routes.map(r=>[r.id,r])),used=new Set([hero.number]);
 const L=new Map(shapes.map(s=>[s.id,line(s.coordinates)])),dirs=async r=>(await get(`${id}/route/${encodeURIComponent(r)}/stops`)).directions,fleet=[];
 const car=(number,shape,start,direction)=>({number,shape,start,direction,l:L.get(shape.id)});
 fleet.push(car(hero.number,shapes.find(s=>s.id===hero.shape),hero.start,hero.direction));
 // the rest of the city: one vehicle every `gap` metres, never on top of another one
 const by={};for(const s of shapes)if(!s.depot&&type.get(s.routeId)?.type===kind&&!type.get(s.routeId).night&&L.get(s.id).len>4000)(by[s.routeId]??=[]).push(s);
 const free=q=>{const a=q.l.at(q.start),h=turn(q.l,q.start);const m=q.l.at(q.start+PACE*21),k=fleet[0].l.at(fleet[0].start+PACE*21);return M(m,k)>110&&fleet.every(o=>M(a,o.l.at(o.start))>70||Math.cos(h-turn(o.l,o.start))<.3)};
 for(const [r,list] of Object.entries(by)){const names=(await dirs(r).catch(()=>[])).map(d=>d.headsign),pick=list.sort((a,b)=>L.get(b.id).len-L.get(a.id).len).slice(0,2);
  pick.forEach((s,k)=>{for(let a=300+Object.keys(by).indexOf(r)*170;a<L.get(s.id).len-900;a+=own.gap){const n=numbers.find(x=>!used.has(x));if(!n)return;const c=car(n,s,a,names[k]??names[0]??'');if(free(c)){used.add(n);fleet.push(c)}}})}
 const out=(c,now)=>{const s=c.start+PACE*(now-AT)/1000,[lat,lon]=c.l.at(s),bus=kind==='bus';return{id:`sim_${c.number}`,zetId:bus?null:c.number,garageNumber:bus?c.number:null,registrationNumber:null,...(c.number===hero.number?hero.extra:{}),type:kind,line:c.shape.routeId,direction:c.direction,lat,lon,lastUpdate:now-4000,currentStopSequence:null,currentStatus:null,currentStopId:null,speed:PACE,bearing:null,tripId:`sim_${c.number}`,routeId:c.shape.routeId,shapeId:c.shape.id,source:'realtime',delaySeconds:0,estimated:!bus,ahead:PACE*10}};
 // the card of the filmed vehicle: real stops of the line, times from the made-up drive
 const h=fleet[0],names=(await dirs(h.shape.routeId)).find(d=>d.headsign===hero.direction).stops,ring=[];let last=-1;
 for(const n of names){const p=stops.filter(s=>s.name===n.name).map(s=>({...s,...h.l.near([s.lat,s.lon])})).filter(s=>s.off<140&&s.arc>last).sort((a,b)=>a.arc-b.arc)[0];if(p){last=p.arc;ring.push({id:p.id,name:n.name,arc:p.arc})}}
 const profile=now=>{const s=h.start+PACE*(now-AT)/1000;return{...out(h,now),progressSource:'live',stops:ring.map((q,i)=>({id:q.id,name:q.name,sequence:i+1,status:q.arc<s?'passed':'upcoming',eta:q.arc<s?null:now+(q.arc-s)/5.2*1000,etaSource:q.arc<s?null:'live'}))}};
 console.log('simulacija',id,'vozila',fleet.length,'stanice',ring.map(q=>`${q.name}@${Math.round(q.arc)}`).join(', '));
 return(path,now)=>path===`/api/vehicles/${id}`?{status:'live',message:'',vehicles:fleet.map(c=>out(c,now)),staleVehiclesDropped:0,lastUpdate:now,source:'gtfs-realtime'}:path===`/api/vehicle/sim_${hero.number}`?profile(now):/^\/api\/vehicle\/sim_/.test(path)?{registrationNumber:null,depot:null,model:null}:/plus\/line/.test(path)?{line:'',hour:'',today:null,week:null,hours:[]}:/line-status/.test(path)?{}:null}

const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i);
const SIMS={
 zet:get=>city(get,{id:'zagreb',kind:'tram',own:{gap:1150},hero:{number:'102417',shape:'6_2',direction:'Črnomerec',start:6372},numbers:[...range(2201,2290),...range(2401,2440),...range(2101,2116),...range(301,340)].map(n=>`10${n}`)}),
 autotrolej:get=>city(get,{id:'rijeka',kind:'bus',own:{gap:2600},hero:{number:'742',shape:'shp_3_264',direction:'SRDOČI - RIVA - TRSAT',start:7650,extra:{model:"MAN A21 Lion's City NL323"}},numbers:range(700,790).map(String)}),
 async hzpp(get){
  const paths={sim_o:await get('trains/paths/path_7OYMOZKmHTPOWFqbT1g3uB'),sim_n:await get('trains/paths/path_5yNRsGYO4TqwTMYKZTVJwi')};paths.sim_ob=[...paths.sim_o].reverse();paths.sim_nb=[...paths.sim_n].reverse();
  const geo=await(await fetch('https://transitly.eu/hzpp/stations.json')).json(),L=Object.fromEntries(Object.entries(paths).map(([k,c])=>[k,line(c)])),ZG='Zagreb Glavni Kolodvor',v=22;
  const make=(number,category,path,start,delay,car,from,to,names)=>{const l=L[path],[series,look,k]=car.split('/'),ring=names.map(n=>{const s=geo.find(g=>g.stop_name.toLowerCase()===n.toLowerCase());return s&&{name:n,...l.near([s.stop_lat,s.stop_lon])}}).filter(s=>s&&s.off<900).sort((a,b)=>a.arc-b.arc);
   return now=>{const s=start+v*(now-AT)/1000,[lat,lon]=l.at(s),b=turn(l,s)*180/Math.PI,t=q=>now+(q.arc-s)/v*1000,next=ring.find(q=>q.arc>s),prev=ring.filter(q=>q.arc<=s).pop();
    return{id:`run_sim${number}`,number,category,from,to,lat,lon,bearing:(b+360)%360,moving:true,ahead:v*30,path,cars:[car],delay,state:'moving',speed:Math.round(v*3.6),leg:{from:prev?.name??from,to:next?.name??to,left:next?next.arc-s:0},progress:Math.round(s/l.len*100),unsure:false,date:'2026-12-31',through:[],station:null,departed:null,finished:null,seen:{delay:now,position:now,vehicles:now,missingSince:null},
     vehicles:[{number:'',name:series,series,type:k==='m'?'electricMotorUnit':'passengerVehicle',look,others:[],from,to}],works:[],buses:[],
     stops:ring.map((q,i)=>({name:q.name,at:t(q),passed:q.arc<=s,bus:false,arrival:i?t(q):null,departure:i<ring.length-1?t(q):null,plannedArrival:i?t(q)-delay*6e4:null,plannedDeparture:i<ring.length-1?t(q)-delay*6e4:null}))}}};
  const O=['Osijek','Našice','Slatina','Virovitica','Pitomača','Bjelovar','Rovišće','Sveti Ivan Žabno','Vrbovec','Dugo Selo','Sesvete','Maksimir',ZG],N=[ZG,'Maksimir','Sesvete','Dugo Selo','Ivanić Grad','Novoselec','Kutina','Banova Jaruga','Novska','Okučani','Nova Gradiška','Slavonski Brod','Strizivojna-Vrpolje','Vinkovci'];
  const T=[make('7777','P','sim_o',L.sim_o.len-7600,12,'6112/2624/m','Osijek',ZG,O),make('7001','P','sim_n',9000,0,'6112/2624/m',ZG,'Novska',N),make('7002','B','sim_nb',L.sim_nb.len-31000,4,'6112/2624/m','Vinkovci',ZG,N),make('7003','P','sim_ob',64000,0,'7023/7379/m',ZG,'Osijek',O),make('7004','B','sim_n',120000,7,'6112/2624/m',ZG,'Vinkovci',N),make('7005','B','sim_o',90000,0,'7023/7379/m','Osijek',ZG,O),make('7006','P','sim_nb',60000,2,'6112/2624/m','Vinkovci',ZG,N),make('7007','P','sim_ob',150000,0,'7023/7379/m',ZG,'Osijek',O)];
  console.log('simulacija hzpp',T[0](AT).stops.map(s=>`${s.name} ${new Date(s.at).toISOString().slice(11,16)}`).join(', '));
  return(path,now)=>path==='/api/trains'?{updatedAt:now,trains:T.map(f=>f(now))}:path.startsWith('/api/trains/paths/sim_')?paths[path.split('/').pop()]:null}};
module.exports=async name=>{const f=SIMS[name];if(!f)throw Error('nepoznata simulacija '+name);return{at:AT,answer:await f(async p=>{const r=await fetch(BASE+p);if(!r.ok)throw Error(`${p} ${r.status}`);return r.json()})}};
