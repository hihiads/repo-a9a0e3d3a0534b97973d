// Koliko vozilima stvarno treba između dviju stanica, po satu te posebno za radne dane i vikend.
// Dok je mjerenja malo, vrijedi vozni red; što ih je više, to više vrijede ona.
const TRUST_TIMETABLE = 1; // vozni red vrijedi kao ovoliko mjerenja (izmjereno 28. 12. 2026.: 1 je točnije od 2, 3 i 5)
const MEMORY = 60; // nakon ovoliko mjerenja starija vrijede upola, da se prati promjena prometa
// shortcut: iznad ovoga se novi parovi stanica ne pamte (ZET ih ima oko 4000), povećati ako mreža naraste ili se promijene oznake stanica
const MAX_SEGMENTS = 12_000;
const BUCKETS = 48;

const zagreb = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zagreb', weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
export function bucketOf(time) {
  const parts = Object.fromEntries(zagreb.formatToParts(time).map(({ type, value }) => [type, value]));
  return Number(parts.hour) + (parts.weekday === 'Sat' || parts.weekday === 'Sun' ? 24 : 0);
}

/** collection: funkcija koja vraća Mongo kolekciju; bez nje se mjerenja pamte samo do restarta */
export function createTravelTimes(collection) {
  const segments = new Map(); // "od>do" -> [broj, zbroj sekundi] za svaki od BUCKETS razreda
  const changed = new Set();
  const loaded = new Set();
  let ready = false; // dok sve nije učitano ne spremamo, da ne pregazimo stara mjerenja

  function add(key, bucket, count, sum) {
    let values = segments.get(key);
    if (!values) {
      if (segments.size >= MAX_SEGMENTS) return;
      segments.set(key, values = new Float32Array(BUCKETS * 2));
    }
    values[bucket * 2] += count;
    values[bucket * 2 + 1] += sum;
    if (values[bucket * 2] > MEMORY) { values[bucket * 2] /= 2; values[bucket * 2 + 1] /= 2; }
  }

  return {
    observe(from, to, time, seconds, planned) {
      // Vozilo koje je skrenulo, čekalo na okretištu ili dobilo krivi GPS ne govori ništa o vožnji između stanica
      if (!(seconds >= 5 && seconds >= planned / 4 && seconds <= planned * 4 + 60)) return;
      const bucket = bucketOf(time);
      add(`${from}>${to}`, bucket, 1, seconds);
      changed.add(bucket);
    },
    seconds(from, to, bucket, planned) {
      const values = segments.get(`${from}>${to}`);
      return values ? (planned * TRUST_TIMETABLE + values[bucket * 2 + 1]) / (TRUST_TIMETABLE + values[bucket * 2]) : planned;
    },
    /** Učita spremljeno (jednom) i spremi razrede koji su se promijenili */
    async sync() {
      if (!collection) return;
      const documents = await collection();
      if (!ready) {
        // Jedan po jedan razred, da učitavanje ne digne memoriju
        for await (const { _id, values } of documents.find({}, { batchSize: 1 })) {
          if (loaded.has(_id)) continue;
          for (let i = 0; i < values.length; i += 3) add(values[i], _id, values[i + 1], values[i + 2]);
          loaded.add(_id);
        }
        ready = true;
      }
      for (const bucket of [...changed]) {
        const values = [];
        for (const [key, entry] of segments) if (entry[bucket * 2]) values.push(key, Math.round(entry[bucket * 2] * 10) / 10, Math.round(entry[bucket * 2 + 1]));
        changed.delete(bucket);
        try {
          await documents.replaceOne({ _id: bucket }, { _id: bucket, values }, { upsert: true });
        } catch (error) {
          changed.add(bucket);
          throw error;
        }
      }
    },
    get size() { return segments.size; }
  };
}
