# places-zagreb.tsv

Mjesta i ulice za pretragu u planeru puta (`backend/services/places.js`): naziv, vrsta, širina i duljina (×100 000).

Izvor: [Overture Maps Foundation](https://overturemaps.org), izdanje 2026-12-16.0, filtrirano na okolicu ZET-ovih stanica.

- Mjesta (sve vrste osim `street`): CDLA-Permissive-2.0; dio podataka Foursquare (Apache-2.0) i AllThePlaces (CC0).
- Ulice (`street`): © OpenStreetMap contributors, ODbL 1.0. Redci `street` dostupni su pod istom licencom.

Kućni brojevi nisu uključeni jer izvor nema otvorenu licencu.

# zet-shapes.json

Trase ZET-ovih linija složene na ulice i tramvajske tračnice karte (`scripts/routes/build.mjs`). Ključ je otisak ZET-ove trase
iz voznog reda, vrijednost zapis "encoded polyline" na 6 decimala. Kad ZET objavi novu trasu, server je nacrta bez izleta do
stanica i u log upiše da treba pokrenuti skriptu; skripta doda samo nove.

Izvor ulica i tračnica: OpenFreeMap / © OpenStreetMap contributors, ODbL 1.0. Datoteka je dostupna pod istom licencom.

# shapes/<grad>.json

Trase gradova po voznom redu (`backend/services/timetableCities.js`), isti zapis uz slovo ispred: `T` je tramvaj po tračnicama, `B` autobus po ulicama.
Osijek i Šibenik u voznom redu nemaju trasa, pa ih od stanice do stanice slaže `scripts/routes/buildStops.mjs`; ostale slaže
`scripts/routes/build.mjs` s trećim argumentom (npr. `split`). Kad prijevoznik objavi nove trase ili redoslijed stanica, skriptu treba ponoviti.

Izvor ulica i tračnica: OpenFreeMap / © OpenStreetMap contributors, ODbL 1.0. Datoteke su dostupne pod istom licencom.
