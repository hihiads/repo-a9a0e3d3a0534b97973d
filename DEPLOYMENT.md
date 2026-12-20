# 🚀 Deployment Guide - Jedinstvena .env konfiguracija

## ✅ Brzi pregled

Transitly koristi **JEDNU `.env` datoteku** za sve konfiguracije (backend + frontend). Vaš hosting provider može jednostavno učitati sve varijable iz jednog mjesta.

## 📋 Environment varijable za hosting provider

Kopirajte ovo u svoj hosting provider dashboard (Environment Variables sekcija):

```env
# MongoDB - OBAVEZNO
MONGODB_URI=mongodb+srv://user:password@cluster.mongodb.net/transit-atlas?retryWrites=true&w=majority

# Security - GENERIRAJTE NOVE VRIJEDNOSTI
SESSION_SECRET=<generirajte-48-random-znakova>
PASSWORD_PEPPER=<generirajte-48-random-znakova>
ADMIN_PANEL_PASSWORD=<nasumična-lozinka-od-najmanje-24-znaka>
ADMIN_HOST=admin.transitly.eu
ADMIN_TOTP_SECRET=<32-nasumicna-Base32-znaka>
AUTH_LOGIN_ENABLED=true
AUTH_REGISTRATION_ENABLED=true
AUTH_GOOGLE_ENABLED=true
AUTH_APPLE_ENABLED=true

# Cloudflare Turnstile - DOBIJETE NA https://dash.cloudflare.com/
TURNSTILE_SITE_KEY=<vaš-cloudflare-site-key>
TURNSTILE_SECRET_KEY=<vaš-cloudflare-secret-key>

# Application
APP_ORIGIN=https://vaša-domena.com
NODE_ENV=production
TRUST_PROXY_HOPS=1
# Cloudflare ispred Rendera: njegove adrese se preskaču kako bi se ograničenja brojala po stvarnom klijentu
TRUST_CLOUDFLARE=true

# Frontend (Vite) - koriste se samo pri build-u
VITE_API_URL=https://vaša-domena.com
VITE_TURNSTILE_SITE_KEY=<vaš-cloudflare-site-key>
SMTP_HOST=<vaš-smtp-host>
SMTP_PORT=587
SMTP_USER=<smtp-user>
SMTP_PASS=<smtp-password>
SMTP_FROM=Transitly <noreply@vaša-domena.com>
APP_BASE_URL=https://vaša-domena.com
GOOGLE_CLIENT_ID=<google-oauth-client-id>
APPLE_CLIENT_ID=<apple-services-id>
APPLE_REDIRECT_URI=https://vaša-domena.com
```

**VAŽNO**: `PORT` varijablu **NE** postavljate - hosting provider automatski postavlja `process.env.PORT`.

### Administratorski pristup

Dodajte admin.transitly.eu kao custom domenu na Renderu. Ostavite CNAME na DNS only dok Render ne potvrdi domenu i izda TLS certifikat. Postavite ADMIN_HOST=admin.transitly.eu.

Generirajte tajnu lokalno u terminalu.

```sh
node -e "console.log(Array.from(require('node:crypto').randomBytes(32), n => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[n & 31]).join(''))"
```

Spremite rezultat kao ADMIN_TOTP_SECRET u Renderu. U aplikaciji za autentifikaciju ručno dodajte vremenski račun s istom tajnom. Formati su Base32, SHA-1, šest znamenki i 30 sekundi. Čuvajte tajnu kao lozinku. Ako izgubite pristup aplikaciji, generirajte novu tajnu i zamijenite vrijednost u Renderu prije ponovne prijave.

Otvorite https://admin.transitly.eu/admin i unesite administratorsku lozinku i trenutni šesteroznamenkasti kod. Admin sesija traje 30 minuta i opoziva se pri odjavi. Sesije, ograničenja i zaštita od ponovne uporabe koda čuvaju se u memoriji jedne instance. Prije skaliranja koristite zajedničku pohranu za ta stanja.

Za dodatni račun `rijetka-vozila` postavite zaseban Authenticator ključ kao `ADMIN_RARE_VEHICLES_TOTP_SECRET`. Generirajte ga istom naredbom i dodajte kao zaseban vremenski račun u Authenticator. U PowerShellu 7 iz korijena projekta generirajte hash lozinke tog računa i spremite izlaz u `ADMIN_RARE_VEHICLES_PASSWORD_HASH`.

```powershell
Read-Host 'Lozinka za rijetka vozila' -MaskInput | node --input-type=module -e "import { hashAdminPassword } from './backend/utils/crypto.js'; import { readFileSync } from 'node:fs'; const password = readFileSync(0, 'utf8').replace(/\r?\n$/, ''); if (!password || password.length > 256) process.exit(1); console.log(await hashAdminPassword(password));"
```

Obje postavke unesite u Render Environment ili lokalni `.env` i ponovno pokrenite poslužitelj. Na `/admin` unesite korisničko ime `rijetka-vozila`, lozinku i kod s njegovog računa u Authenticatoru. Taj račun dodaje vozila u postojeći ZET katalog. Puni administrator može ostaviti polje korisničkog imena prazno.

Puni administrator i `rijetka-vozila` u odjeljku **Fotografija vozila** unose ZET ID, model i JPG, PNG ili WebP fotografiju do 1 GB i 50 megapiksela. Učitavanje ide u dijelovima od 4 MiB na privremeni disk. Poslužitelj sprema samo obrađenu WebP sliku bez metapodataka u `dashboard_vehicle_photos` u postojećem MongoDB-u. Puni admin može zamijeniti učitanu fotografiju, a `rijetka-vozila` može dodati prvu. Profil vozila koristi učitanu sliku ili postojeće fotografije modela. Ako se poslužitelj ponovno pokrene tijekom učitavanja, pokrenite novi upload. [Render datotečni sustav](https://render.com/docs/free#local-files-lost-on-redeploy)

U produkciji na transitly.eu, www.transitly.eu i Renderovoj zadanoj domeni provjerite da /admin i /api/admin/settings vraćaju 404. Na admin domenu prijava se omogućuje nakon postavljanja tajne. /api/system/status služi provjeri dostupnosti. Detalji feedova dostupni su nakon prijave u panel.

### Cloudflare cache i ograničenje za vozila

Na javnim hostnameovima označite `GET /api/vehicles/zagreb` bez queryja kao *Eligible for cache*. Za Edge TTL i Browser TTL koristite postavke koje poštuju zaglavlja Origina. Zadržite `Origin` u ključu cachea. Uspješni odgovori s vozilima imaju TTL od 10 sekundi na Cloudflareu. Provjerite `CF-Cache-Status` i `Age` ponovljenim čitanjem iste adrese. [Cloudflare Cache Rules](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)

U Cloudflare WAF-u dodajte rate limit po IP adresi na `starts_with(http.request.uri.path, "/api/vehicles/")` i uključite brojanje odgovora iz cachea. Uskladite prag s limitom aplikacije od 120 zahtjeva u 60 sekundi, ovisno o razdobljima koja podržava vaš plan. Provjerite da `TRUST_PROXY_HOPS` odgovara Renderovu ulaznom proxyju i da se zahtjevi različitih klijenata broje zasebno. [Cloudflare WAF pravilo za ograničenje zahtjeva](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/)

Kad su prijava ili registracija uključene, produkcija zahtijeva `MONGODB_URI`, `SESSION_SECRET` i `PASSWORD_PEPPER`. Postavite zasebne tajne od najmanje 32 znaka. Za postojeće račune zadržite pepper s kojim su hashirane njihove lozinke. Nakon pokretanja provjerite da db.users.getIndexes() prikazuje createdAt TTL indeks od 86400 sekundi s filtrom emailVerified: false. Za Gemini koristite zaseban ključ ograničen na Gemini API i provjerite postavke potrošnje. Postavite točan HTTPS origin aplikacije u `APP_ORIGIN`, HTTPS adresu u `APP_BASE_URL` i SMTP s TLS-om. Za prijavu lozinkom, registraciju i zahtjev za resetiranje lozinke postavite produkcijski Turnstile ključ i tajnu. Turnstile hostname mora biti konfigurirani javni HTTPS host aplikacije. Instalirana aplikacija dohvaća widget s tog hosta, pa na uređajima provjerite novi build prije objave. Stare email poveznice s tokenom u queryju treba zamijeniti novim poveznicama.

### Obavijesti "vozilo stiže" (Web Push)

Korisnik na stanici klikne zvono uz polazak i odabere koliko minuta prije dolaska želi obavijest. Obavijest stiže
i kad je stranica zatvorena (Chrome, Edge, Firefox, Samsung Internet; na iPhoneu samo kad je Transitly dodan na
početni zaslon, iOS 16.4+). Praćenja su u kolekciji `arrival_watches` (TTL indeks ih sam briše), a poslužitelj ih
provjerava svakih 30 sekundi.

- Ništa nije obavezno postaviti: bez `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` poslužitelj pri prvom korištenju
  generira par ključeva i sprema ga u MongoDB (`push_settings`), pa preživi restart i deploy.
- Ako ključeve postaviš ručno (`npx web-push generate-vapid-keys`), nemoj ih kasnije mijenjati: promjena ključa
  poništava sve postojeće pretplate (korisnici moraju ponovno uključiti obavijest).
- Bez `MONGODB_URI` obavijesti nisu dostupne (zvono javlja da obavijesti trenutačno nisu dostupne).

## 🔐 Generiranje sigurnih tajni

Pokrenite ovu komandu **DVAPUT** (jednom za SESSION_SECRET, jednom za PASSWORD_PEPPER):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

## 🏗️ Build i Start komande

### Build Command:
```bash
npm install && npm run build
```

### Start Command:
```bash
npm start
```

## 🔧 Hosting Provider Setup (primjer: Render/Heroku/Railway)

### 1. MongoDB Atlas
1. Idite na https://cloud.mongodb.com/
2. Create Cluster → Shared (besplatno)
3. Database Access → Add User (username/password)
4. Network Access → Add IP Address → dozvolite samo izlaznu IP adresu aplikacijskog hostinga; koristite `0.0.0.0/0` samo privremeno ako hosting nema stabilne izlazne IP adrese.
5. Cluster → Connect → Application → Kopirajte connection string
6. Zamijenite `<password>` s vašom lozinkom u `MONGODB_URI`

### 2. Cloudflare Turnstile
1. Idite na https://dash.cloudflare.com/
2. Turnstile → Add Site
3. Unesite vašu domenu (npr. `transit-atlas.onrender.com`)
4. Kopirajte Site Key i Secret Key
5. Dodajte u env varijable

### 3. Environment Varijable
Dodajte **SVE** varijable iz liste gore u hosting provider dashboard.

**Render primjer:**
- Dashboard → Your Service → Environment
- Dodajte svaku varijablu pojedinačno (Name → Value)

**Heroku primjer:**
```bash
heroku config:set MONGODB_URI="mongodb+srv://..."
heroku config:set SESSION_SECRET="..."
# ... itd
```

### 4. Deploy
- Push kod na GitHub
- Povežite GitHub repo s hosting providerom
- Automatic deploy će pokrenuti build i start komande

## ✅ Provjera da li radi

Nakon deploya, provjerite:

```bash
# 1. API status
curl https://vaša-domena.com/api/system/status

# 2. Frontend učitava se
curl https://vaša-domena.com/

# 3. GTFS podaci
curl https://vaša-domena.com/api/stops/zagreb
```

## 🐛 Troubleshooting

### Server ne pokreće se
**Provjera:** Logs u hosting provider dashboard
- **Greška**: `MONGODB_URI not configured`
  - **Rješenje**: Provjerite da je `MONGODB_URI` točno postavljen

- **Greška**: `MongoDB connection failed`
  - **Rješenje**: Provjerite IP allowlist u MongoDB Atlasu i dozvolite izlaznu IP adresu hostinga.

### Frontend pokazuje CORS grešku
**Rješenje**: Provjerite da `APP_ORIGIN` sadrži vašu domenu:
```env
APP_ORIGIN=https://vaša-domena.com,https://www.vaša-domena.com
```

### Turnstile ne radi
**Rješenje**:
1. Provjerite da ste dodali domenu u Cloudflare Turnstile dashboard
2. Provjerite da su ključevi točni
3. Za localhost developmenet, dodajte `localhost` u Turnstile domene

### Build timeout
**Rješenje**: Neki provideri imaju timeout na buildu. Povećajte timeout ili upotrijebite:
```bash
npm ci --prefer-offline && npm run build
```

## 📊 Monitoring

Nakon deploya, pratite:
- **CPU/Memory**: U hosting provider dashboardu
- **MongoDB**: MongoDB Atlas → Metrics
- **Error logs**: Hosting provider logs
- **Uptime**: UptimeRobot ili sličan servis

## Stripe Checkout – dodatni dizajn

Dodatni dizajn trajno se otključava na potvrđenom Transitly računu nakon uspješnog jednokratnog plaćanja od 5,99 EUR. U Stripeu izradite proizvod s jednokratnom cijenom od 599 centi (EUR) i aktivirajte kartice te Google Pay u postavkama načina plaćanja. Stripe prikazuje Google Pay kada ga kupčev uređaj podržava.

Postavite serverske varijable u odgovarajućem okruženju:

```env
STRIPE_SECRET_KEY=
STRIPE_DESIGN_PRICE_ID=
STRIPE_WEBHOOK_SECRET=
APP_BASE_URL=https://transitly.eu
```

Dok varijabla `PLUS_FREE` nije postavljena na `false`, Transitly Plus i novi dizajn besplatni su svima (i bez prijave), a kupnja je isključena. Kad naplata bude spremna, postavite `PLUS_FREE=false` uz Stripe varijable.

Ista kupnja otključava i Transitly Plus (moja ploča polazaka, točnost linija, reprodukcija vožnje). Podaci za Plus bilježe se jednom u minuti u kolekcije `plus_line_punctuality` (7 dana) i `plus_vehicle_tracks` (3 dana), a rute `/api/plus/*` traže prijavu i kupnju.

Stripeov webhook je `/api/payments/stripe`. Pretplatite odredište na događaje `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` i `checkout.session.async_payment_failed`, zatim njegov signing secret postavite kao `STRIPE_WEBHOOK_SECRET`. Tajni API ključ i signing secret ostaju na poslužitelju. Checkout je Stripeova hostana stranica i ne traži Stripe publishable key u frontend kodu.

Sandbox i produkcija imaju odvojene ključeve, proizvode, cijene, webhook tajne i baze. Za lokalni test koristite `NODE_ENV=development` i sandbox ključ; povrat URL-a može biti `http://localhost:3001`. Stripe CLI može proslijediti sandbox webhooks na lokalnu rutu. U produkciji koristite live ključ, live Price ID i HTTPS adresu. Prije aktivacije stvarne naplate provjerite testnu uplatu, potvrdu webhooka, prikaz kupljenog dizajna nakon ponovne prijave te uvjete kupnje.

## 🔄 Ažuriranje

Za deploy novih promjena:
1. Push na GitHub
2. Hosting provider automatski rebuilda
3. Server restarta s novim kodom

Ako mijenjate env varijable:
1. Ažurirajte u hosting provider dashboardu
2. Ručni restart servera (Dashboard → Restart)

## 💡 Best Practices

✅ **DOs:**
- Generirajte nove tajne za svaki environment (dev/staging/prod)
- Koristite MongoDB Atlas whitelisting (ne `0.0.0.0/0` u produkciji ako je moguće)
- Postavi Cloudflare DDoS zaštitu
- Redovito provjeravajte logove

❌ **DON'Ts:**
- Ne commitajte `.env` u Git
- Ne dijelite SESSION_SECRET ni PASSWORD_PEPPER
- Ne koristite dummy Turnstile ključeve u produkciji
- Ne ostavljajte MongoDB lozinku u plain text fileovima

## 🆘 Potrebna pomoć?

Provjerite:
1. Hosting provider logove
2. MongoDB Atlas metrics
3. Browser Network tab (F12)
4. Backend response headers

---

**Sve postavke u jednoj `.env` datoteci = jednostavan deployment! 🎉**
