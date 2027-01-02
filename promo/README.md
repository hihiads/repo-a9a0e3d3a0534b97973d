# Transitly promo shorts

One run makes one new vertical video (1080×1920, 30 fps, 12–20 s) and schedules it on TikTok through Buffer.

## Steps

```bash
cd promo
npm i --silent && pip install -q --break-system-packages scipy onnxruntime supertonic
python3 publish.py status                          # what was already posted, and how many views each got
mkdir -p work/<slug>                                # write work/<slug>/spec.json and scene.js, start from example/detektiv (Zagreb) or example/rijeka
node capture.cjs <slug> <name> '[["goto","/"],["wait",20],["zoom",2],["roll",27],["vehicle","ramvaj linije 6,"],["roll",70],["text"]]'
python3 build.py <slug>                             # voices, data.json, mix.wav; listens to every word; must end with ZVUK OK
node render.js <slug> stills 0,1.4,3,5,7,9,11,14    # look at work/<slug>/stills.jpg and fix, usually 2–3 rounds
node render.js <slug> && ./finish.sh <slug>         # about 90 s; look at work/<slug>/qa.jpg
python3 govor.py <slug>                             # listens to the finished video; at least 97 % of the letters must be right
python3 publish.py post <slug>                      # next free slot, 12:30 or 18:30 Zagreb time
```

The Buffer key (and the ElevenLabs one) is added by the environment's network proxy. There is no key to look for, print or ask for.
`work/` is not committed. A daily run changes no other files, commits nothing and pushes nothing.

## Never

- Publish a video that has not passed the pronunciation check, or loosen, skip or edit that check to get a video out. The owner asked for this. If the speech models cannot be downloaded, publish nothing and say so.
- Publish when a check fails, a frame looks broken or `build.py` does not end with `ZVUK OK`. Fix it, or stop and say what failed.
- Repeat an idea, joke or opening line that `publish.py status` shows or that is in the list below.
- Say or write: official app, cooperation with ZET or HŽPP, "zauvijek besplatno", accuracy percentages, buying tickets, "preuzmi aplikaciju" (it is a website, not in the stores).
- Use real people, other brands' logos, politics, accidents, insults aimed at drivers or passengers, or any name, email or location of a private person.
- Invent numbers. Every number in the video or description comes from what `capture.cjs` just filmed (its `text` step prints the screen).

## Facts

- ZET vehicles are live on the map from GPS. The last fix can be about a minute old and the position in between is estimated.
- HŽPP train positions are estimates from the timetable and reported delays, not GPS. Credit `Podaci: hzpp.top` on screen. Trip planning ("Kamo ideš?") is for ZET, by timetable.
- Rijeka (Autotrolej buses, `transitly.eu/rijeka/`, live since 31 December 2026): positions are live from Autotrolej's open data, delays and arrivals are estimates. It has the timetable, stop departures and the 3D map, but no trip planning, news or bikes. Rijeka has no trams. There is no agreement with Autotrolej. The on-screen note adds `Podaci: Autotrolej, Transitous (CC BY 4.0)`. Only one to three buses run at night, so film by day. Most videos stay about Zagreb.
- Delay certificate ("Potvrda o kašnjenju", ZET only, live since 1 January 2027): menu, "Potvrda o kašnjenju", line, about what time, day, "Nađi vožnju", pick the ride; or tap a ZET vehicle that is 5 minutes or more late. It shows the line, minutes, date, direction, a table of stops and a code anyone can check at transitly.eu/potvrda. Late rides are kept 3 days, a certificate 120 days. It is not a ZET document: never say that a school or employer must accept it or that it proves someone was on board; times per stop are estimates. Film it with a made-up ride, no personal data, and the label "SIMULIRANI PRIKAZ".
- Advertise only Zagreb, Rijeka and the trains. Split, Zadar, Pula, Šibenik, Sisak, Osijek, Dubrovnik and Karlovac are not open to users (2 January 2027); do not show or mention them, nor the trial address. Claim no accuracy from the new learning of street speeds.
- The 3D map (Zagreb and Rijeka) follows the real sun, so film it between 8:00 and 15:30 in winter for a day picture. Building heights are mostly estimated: never call it an exact model. Its note adds `Overture Maps, Microsoft (ODbL), Meta/WRI CHMv2`.
- Whenever the map is visible, show the note `Karta: OpenFreeMap © OpenMapTiles © OpenStreetMap`.
- Description ends with: independent project, not ZET's official app; the voice is AI (Supertonic 3); the date of the map footage.
- Do not film at night and present it as day. Buttons and texts must be the app's own.

## What works

- The first second already shows the joke, with a caption on frame 0. One simple situation everyone in Zagreb knows, one twist, then the phone for 2.5–4 s, then the vehicle arrives and the brand card (last 2 s).
- Best so far: the visitor in Rijeka whose burek a seagull steals (6362 views, 496 likes in two days, against 50–1200 views for the others). Local rivalry, a local who answers drily, an animal thief. Rijeka deserves more videos.
- 5–7 spoken lines of 2–6 words. Look at the views in `publish.py status` and do more of what did well.
- Wide framing: whole bodies visible, never a face filling the screen. Something new in every video: place, prop, weather, costume, structure. Pigeons are the running gag.
- Description: long (600–1200 characters), funny, in natural Croatian, with a question for the comments, and exactly 5 hashtags.
- Instagram: `python3 publish.py post <slug> now instagram`, only for finished videos the owner names. No new videos for Instagram; scheduled runs post to TikTok only.
- Already used: walking vs tram, friend "arriving", granny who knows, Zagreb pigeon, three trams at once, four types of passengers, ZET live, HŽPP live, night lines, asking for directions to the zoo, rare vehicle, quiz at the stop, race to Maksimir, "još pet minuta", detective, the visitor from Zagreb who waits for a tram in Rijeka while a seagull steals the burek, granny riding a tram from her armchair, the stairs to Trsat, the late train and the coffee.

## Croatian and the voice

- Proofread every line and the description. Lines are called šestica, sedmica, jedanaestica; instrumental is **sedmicom**, never "sedmikom". Check cases and č/ć, ž, š, đ.
- Write numbers, times and abbreviations as words in `say`; use `show` (same number of words) when the caption should differ. Avoid English words in `say`.
- If build.py flags a c, reword the line.
- `govor.py` writes down what two speech models hear and compares it with `say`, letter by letter. The first run downloads 1.6 GB to `~/.cache/govor`. `build.py` records a voice again, three times at most, until every word is heard as written. If a word still fails, replace it with a simpler one; do not misspell `say` to please the check.
- The check hears wrong sounds, not wrong stress, melody or a foreign accent. Prefer short, common words, and avoid long rows of consonants.
- Voices come from `glas.py`: Supertonic 3 with a real Croatian language setting, on this machine, no key, no quota, chosen by the owner on 31 December 2026 because ElevenLabs sounded foreign. The first run downloads 400 MB. Every line is recorded on its own, five takes at most, and `govor.align()` times the letters. Weak spots: "Trg" alone at the end of a sentence, "tramvaj" now and then; reword the line. `"tts":"11"` in spec.json switches back to ElevenLabs; use it only if the owner asks.
- Voices: `narator` (deep man), `decko` (young man), `cura` (young woman), `baka` (older woman). Unchanged lines are cached. Only ElevenLabs costs credits (10,000 a month on the free plan, no native Croatian voices).

## spec.json

`dur`, `cover` (second used as thumbnail), `lines` [{t, voice, say, show?, col?, top?}], `ev` (named times used by scene and sounds), `clips` [{t0, dir, n, from?, tap:[x,y,s], zoom:[x,y,k,s,dur]}] (x and y as printed by capture.cjs), `music` {bpm, ch, mel 1–3, mar?, gain}, `sfx`, `caption`.
Times may be numbers or `"phone+0.3"`. A sound is `[time, name, gain, pan, [args]]` with any function from `sound.py`, or `["@walk",from,to]`, `["@arrive",from,to]`, `["@phone",t]`, `["@brand",t]`. Keep animal sounds and crowds off the spoken lines.

## Scene API (`web/engine.js`, `web/props.js`)

A scene builds its objects once and sets `window.setTime = async t => {...}`, which must depend only on `t`.

- World: people stand on the pavement, x −7.6…−1.62, y .14, facing +z (the camera). Vehicles run along z at x 0 (`placeZ(v, noseZ)`), a bus also at x 3.1. A stopped tram has its nose at z≈2.6. The stop pole is at x −1.95, z 1.6; the shelter at −5.6, −4.2.
- `buildStreet({sky,stopName,plates,tracks})`, `setSky('day'|'cloudy'|'sunset'|'morning')`, `buildStreet({sky:'noc'})` for night (lamps, lit windows, headlights; build the street before the vehicles and do not change the sky later), `street.pole|shelter|clouds`, `tree`, `bench`, `SKIES`.
- Rijeka: `buildStreet({tracks:false,rijeka:true,stopName,plates})` (Trsat hill, City Tower, orange stop), `bus({rijeka:true,line,dest,num})` (orange and cream), `pigeon({gull:true})` (seagull), sound `gull`. `capture.cjs` films Rijeka when the first step is `["goto","/rijeka/"]`.
- `stick({hair:'tuft|bun|short|pony',hat:'cap|bucket|fedora',shirt,skirt,scarf,pack,bag,cane,scale,seed,face:{glasses,wrinkle,lash}})`, `put(g,x,y,z,ry)`, `setPose(g,POSE.walk(t))`, `mixPose`, `setFace(g,track([[time,'face',{px,py}],…],t),t,{talk:env(line,t)})`. Faces: `FACE`. Hand target: `kL|kR:[x,y,z,1]` in torso space. A phone in hand: `g.userData.phone.visible`.
- `pigeon({scale,pack,tie,seed})`, `setPigeon(g,'walk|stand|peck|fly|spread',t,{lid,brow,ba,open,hx,hp})`, `flyPath(g,t,t0,t1,a,mid,b)`.
- `tram({line,dest,num,load:'some|full|empty'})`: num 22xx is the older rounded tram, 2401–2440 the new one with the black and cream face. `bus({line,dest,num,man,zglob})`: `man:true` has the black face, `zglob:true` is the 18 m articulated one. Drawn after real photos of 2217, 2425, 184, 373, 527 and 3511; vary them between videos. Both have `v.userData.open(0…1)`, `v.userData.doorZ(i)`, `slide(t,a,b,z0,z1)` for braking, `leave(t,a,z0)`, `path([[t,x,z],…],t)` for walking.
- `runCam([{t,p,p2,l,f}],t)`, `label('')(t,from,to,x,y,rot,text)`, `dom('note',…)`, `flash`, `drawCaps(C,t,{top})`, `drawBrand(t,ev.brand)`, `render()`.
- `buildRecPhone().userData.set(t,from,to,DATA.clips,{x,y,k,ry})` plays the filmed app; y −.235, k 1.02 shows the whole phone, y −.03, k 1.36 brings the vehicle card close.
- 3D ride: `capture.cjs <slug> <name> '[["goto","/rijeka/","3d"],["click","Pretraži vozila i stajališta"],["fill","#vehicle-search input",0,"<garage number>"],["wait",5],["clickCss","#vehicle-search ul button"],["wait",30],["hide"],["wait",15],["press","Vozi se s njim"],["roll",90]]'` films only the map while the camera dives to the bus and follows it. `buildFull()(t,from,to,DATA.clips[i])` shows it over the whole picture (see example/rijeka). Without `hide` and with `["click","Vozi se s njim"]` the vehicle card stays, for the phone. Take a number that `/api/vehicles/<zagreb|rijeka>` shows moving. Allow two minutes per 100 frames.
- Simulated traffic (only when the owner asks for it): a 4th argument `zet`, `autotrolej` or `hzpp` to `capture.cjs` fills the map with made-up vehicles from `sim.cjs` at a fixed daytime. Only our own browser sees them. Every shot with such a map must carry the label "SIMULIRANI PRIKAZ" (`label()`), and the description must say that the positions are made up. Filmed vehicles: tram 6 `102417`, bus 2 `742`, train `7777`.
- Railway: `station({name,peron,hall})` (platform, canopy, clock; `hall:false` for a small stop) and `train({num,dest})` (red and white 6112, `placeZ`/`open` like a tram), plus `suitcase()` and `railCap(head)`.
- Props: `confetti`, `fall` (snow, leaves), `seasons`, `snowHat`, `beard`, `nest`, `car` (also taxi), `snail`, `banner`, `burek`. Build new ones from `mesh`, `rbox`, `cyl`, `sph`, `ctex`.
- TikTok covers the bottom 18 % and the right 12 % of the screen: keep text and faces out of there.
