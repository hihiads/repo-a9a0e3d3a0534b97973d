# Sigurnosni audit

## 2026-12-27: ZET, HŽPP i AWS (preopterećenje i ranjivosti u kodu)

Pregled koda, ovisnosti i skripti za poslužitelj. Trajanje zahtjeva mjereno je samo lokalno; na živu stranicu nije slan nikakav testni promet.

### Ispravljeno

| # | Ozbiljnost | Nalaz | Popravak |
|---|---|---|---|
| 1 | Visoka | Poslužitelj je slušao na svim mrežnim adresama, a treba primati samo promet iz Cloudflare Tunnela. | Izvan Rendera sluša na `127.0.0.1` (`LISTEN_HOST` to mijenja); `deploy/aws.sh` više ne otvara web-port. |
| 2 | Visoka | `mongodb` i `mongoose` s poznatim ranjivostima u produkciji; `vite` i `cross-spawn` pri izradi. | Ažurirano; `npm audit --omit=dev` javlja 0. |
| 3 | Srednja | HŽPP: svaka pretraga posjetitelja slala je novi upit HŽPP-u, bez ukupne granice. | Isti upit dijeli se 30 s (popis kolodvora 1 h), najviše 240 upita u minuti ukupno, a veličina se provjerava tijekom čitanja. |
| 4 | Srednja | ZET: planer, stranice stanica i zasloni računaju se pri svakom otvaranju, uz preširoko ili nikakvo ograničenje. | Planer 30/min po korisniku i 300/min ukupno, stranice 120/min po korisniku, polasci iste stanice računaju se jednom u 5 s. |
| 5 | Srednja | Predmemorija stanica po liniji primala je izmišljene oznake linija i rasla bez granice. | Nepoznate linije ne spremaju se. |
| 6 | Srednja | Povijest vozila i dnevni podaci čitali su bazu bez vlastitog ograničenja. | Dodana ograničenja po korisniku. |
| 7 | Srednja | Tuđi Cloudflare Worker mogao je birati adresu po kojoj se broje ograničenja. | Adresa Workera broji se kao klijent, a ne kao proxy. |
| 8 | Srednja | GitHub build pokretao je tuđe pakete s pravom pisanja u repozitorij. | Build ima samo čitanje, objava je zaseban posao, a akcije su vezane na točan commit. |
| 9 | Niska | Izmišljeni nazivi preglednika mogli su puniti bazu posjeta. | Najviše 300 novih uređaja dnevno po mreži. |
| 10 | Niska | Mnogo lažnih obavijesti moglo je istisnuti prave. | Prvo se obrađuju one koje prije istječu; podsjetnici za polazak 60 dnevno po korisniku. |
| 11 | Niska | Postavke administratora (npr. isključena registracija) brisale su se pri objavi nove verzije. | Spremaju se izvan mape aplikacije. |
| 12 | Niska | `http://` nije preusmjeravao na `https://`; neispravna adresa vraćala je grešku 500. | Preusmjeravanje 301; neispravna adresa vraća 400. |

### Ostaje

- **Alati za izradu:** `@capacitor/assets` i `tar` (preko `@capacitor/cli`) imaju prijavljene ranjivosti bez kompatibilnog popravka. Ne rade na poslužitelju.
- **Objava i aplikacija dijele korisnika na poslužitelju**, pa bi zlonamjeran npm paket pri izradi mogao pročitati postavke aplikacije.
- **Veliki napad s mnogo adresa** zaustavlja Cloudflare, ne aplikacija; zajednička granica planera tada može privremeno odbiti i prave korisnike.
- **Node i cloudflared** na poslužitelju ne ažuriraju se sami.

## 2026-11-30: prvi audit

Obuhvat: backend (`backend/`), frontend (`src/`, `Transitly Hzpp/`), mobilne konfiguracije
(`android/`, `ios/`, `capacitor.config.ts`), ovisnosti, tajne u repozitoriju i zaglavlja na živoj stranici.

Ukratko: temelji su dobri (argon2id s paprom, regeneracija sesije pri prijavi, jednokratni hashirani tokeni,
CSRF zaštita provjerom origina, rate limiti, Turnstile, admin iza posebnog hosta s lozinkom i TOTP-om,
stroga CSP). `npm audit` ne javlja ranjivosti, a u repozitoriju i povijesti nema tajni. Nađeno je nekoliko manjih
propusta koji su ispravljeni, i jedan stvaran operativni problem (IP klijenta iza Cloudflarea).

## Ispravljeno

| # | Ozbiljnost | Nalaz | Popravak |
|---|---|---|---|
| 1 | Srednja | **Rate limiti su se brojali po Cloudflareovoj rubnoj adresi, ne po klijentu.** `trust proxy = 1` iza Rendera i Cloudflarea daje IP edge servera. Svi korisnici dijele ograničenja (pet neuspjelih prijava s bilo koga zaključava prijavu ostalima, `apiLimiter` se dijeli), a u logu aktivnosti i Turnstile provjeri zapisuje se krivi IP. Uočeno po tome što su tri uzastopna zahtjeva s iste mreže vratila `ratelimit-remaining` 553, 573, 552. | `backend/config/trustProxy.js`: uz izravne proxyje preskaču se samo adrese iz Cloudflareovih objavljenih raspona. Zahtjev koji zaobiđe Cloudflare ne može lažnim `X-Forwarded-For` odabrati svoju adresu. Isključuje se s `TRUST_CLOUDFLARE=false`. |
| 2 | Niska | **Proxy prema HŽPP-u prosljeđivao je tuđi sadržaj.** Status, `Content-Type` i tijelo upstreama izlazili su s našeg origina bez provjere (npr. HTML stranica s greškom), a `lang` je išao u zaglavlje bez provjere. CSP blokira izvršavanje skripti, ali tuđi HTML pod našom domenom nije prihvatljiv. | `backend/services/hzppProxy.js`: dopušteni su samo poznati parametri s provjerenim oblikom (inače 400), a odgovor se prosljeđuje samo ako je JSON i manji od 5 MiB; sve drugo postaje generička JSON greška. |
| 3 | Niska | **Vremenski kanal za otkrivanje računa.** Pri registraciji i zaboravljenoj lozinci slanje emaila čekalo se prije odgovora, a događa se samo za postojeće (reset) odnosno nove (registracija) račune. Trajanje odgovora otkrivalo je postoji li račun. | `backend/services/deliverEmail.js`: u produkciji se email šalje u pozadini, a zadatak sam poništava token pri grešci. U razvoju se i dalje čeka, da lokalni tokeni rade. |
| 4 | Niska | **Neograničen rast baze preko IPv6 adresa.** Dnevna aktivnost spremala je jedan dokument po punoj IPv6 adresi. Napadač s vlastitim /64 mogao je rotiranjem adresa stvarati proizvoljno mnogo dokumenata (TTL 30 dana). | `backend/services/activity.js`: IPv6 se broji po /64 prefiksu. |
| 5 | Niska | **Sesije bez apsolutnog roka.** `rolling: true` produljuje sesiju svakom aktivnošću, pa ukradeni kolačić vrijedi dok ga netko koristi. | `backend/middleware/auth.js`: sesija vrijedi najviše 30 dana od prijave (`authenticatedAt`). Starije sesije dobivaju odbrojavanje pri prvom zahtjevu. |
| 6 | Niska | **Brisanje računa kao oracle za lozinku.** Ograničenje je bilo samo po IP adresi (10/min), pa je netko s ukradenom sesijom mogao pogađati lozinku. | `DELETE /api/auth/me`: dodatno ograničenje 5 neuspjelih pokušaja po računu u 15 minuta. |
| 7 | Niska | **CSP je dopuštao slike s bilo kojeg HTTPS hosta** (`img-src https:`), što omogućuje praćenje i iznošenje podataka putem slika. | `img-src` je ograničen na vlastiti origin, `data:`, `blob:` i OpenStreetMap pločice (jedini vanjski izvor slika u aplikaciji). |
| 8 | Niska | **Vanjske poveznice iz podataka** (izvor modela vozila, autor i licenca fotografije) išle su izravno u `href`. Trenutačno su podaci pouzdani (admin traži https), ali nema zaštite u dubini. | `src/services/safeUrl.ts`: samo `http(s)` bez korisničkih podataka, uz `rel="noopener noreferrer"`. |

Svaki popravak ima automatske testove (ukupno 56 prolazi), a poslužitelj je pokrenut lokalno i provjeren.

## Provjereno, bez nalaza

- **Ovisnosti:** `npm audit` (s dev ovisnostima i bez) javlja 0 ranjivosti.
- **Tajne:** nema ključeva ni lozinki u repozitoriju ni povijesti; `.env.example` sadrži samo prazna mjesta.
- **Zaglavlja na transitly.eu:** HSTS s preloadom, CSP, `nosniff`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`, COOP/CORP; nema `X-Powered-By`; source mape nisu objavljene; `/.env`, `/.git`, `/backend` vraćaju 404.
- **Autentikacija:** argon2id s paprom, regeneracija sesije pri prijavi, `sessionVersion` poništava sesije nakon
  promjene lozinke, tokeni su 256-bitni i spremljeni kao hash, jednokratni i vremenski ograničeni, provjera
  `nonce`/`aud`/`iss` za Google, odgovori ne otkrivaju postoji li račun.
- **Autorizacija i CSRF:** provjera `Origin` na svim stanja-mijenjajućim rutama, admin kolačić `SameSite=Strict`
  na `/api/admin`, admin dostupan samo na `ADMIN_HOST`, uspoređivanje lozinke vremenski stabilno, TOTP s zaštitom od ponovne upotrebe.
- **Injekcije:** svi ulazi u upite prolaze `express-validator` (`isString`) ili regex prije nego dođu do Mongoosea;
  nema `eval`, `child_process` ni opasnih `innerHTML` na vlastitom sučelju (React escapira, ikone vozila escapiraju broj linije).
- **Datoteke i mreža:** upload slika provjerava stvarni tip (`file-type`) i prekodira sa `sharp`; GTFS preuzimanje
  je ograničeno na dopušteni HTTPS origin bez preusmjeravanja izvan njega; ZIP se raspakira samo u dopuštena imena datoteka.
- **Mobilne aplikacije:** `allowBackup=false`, `usesCleartextTraffic=false`, nema `allowNavigation` ni `server.url`.
- **Service worker:** ne kešira ništa.

## Ostaje (nije mijenjano)

- **Zajednički limit za povratne informacije:** `/api/feedback` ima globalno ograničenje od 100 na sat, pa ga netko s
  desetak IP adresa može potrošiti i blokirati prijave drugima na sat vremena. Prihvatljivo uz trenutačni promet.
- **Lozinke:** minimalno 8 znakova bez provjere procurjelih lozinki. Preporuka: provjera protiv popisa procurjelih lozinki
  (npr. k-anonimni upit) ili duža minimalna duljina.
- **Admin sesije u memoriji:** nestaju pri restartu i ne rade s više instanci; prihvatljivo za jednu instancu.
- **Opće ograničenje po IP-u i napadač s vlastitim Cloudflare računom:** ispravak #1 vjeruje Cloudflareovim adresama, pa
  netko tko do origina dođe preko vlastitog Cloudflarea (npr. Workerom) može odabrati svoj `X-Forwarded-For`. Za potpunu zaštitu
  na Cloudflareu uključi "Authenticated Origin Pulls" ili ograniči ulaz na Renderu.
- **Rubni cache:** Cloudflare ne kešira `/api` odgovore (`cf-cache-status: DYNAMIC`); za to treba Cache Rule (vidi `DEPLOYMENT.md`).
