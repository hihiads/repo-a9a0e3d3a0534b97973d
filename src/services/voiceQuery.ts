// Glasovna pretraga: "kad ide šestica s Trga" -> traži stanicu "Trga"; "gdje je 109" -> linija 109.

const NUMBER_WORDS: Record<string, string> = {
  jedinica: '1', dvojka: '2', trojka: '3', četvorka: '4', cetvorka: '4', petica: '5', šestica: '6', sestica: '6',
  sedmica: '7', osmica: '8', devetka: '9', desetka: '10', jedanaestica: '11', dvanaestica: '12', trinaestica: '13',
  četrnaestica: '14', cetrnaestica: '14', petnaestica: '15', sedamnaestica: '17'
};
const FILLER = new Set(['kad', 'kada', 'ide', 'idu', 'dolazi', 'stiže', 'stize', 'je', 'gdje', 'gde', 'koliko', 'još', 'jos', 'sljedeći', 'sljedeća', 'iduća', 'idući', 'linija', 'linije', 'tramvaj', 'autobus', 'bus', 'broj', 'mi', 'molim']);
const PREPOSITIONS = new Set(['s', 'sa', 'na', 'od', 'do', 'kod', 'prema', 'iz']);

// Izgovoreno ime stanice dolazi u padežu ("s Trga", "do Kolodvora"): skida se zadnji samoglasnik da
// pretraga (svaka riječ mora biti dio imena) nađe "Trg", "Kolodvor"
const stem = (word: string) => word.length >= 5 && /(og|om|oj|ih|im)$/.test(word) ? word.slice(0, -2)
  : word.length >= 4 && /[aeiu]$/.test(word) ? word.slice(0, -1) : word;

/** Iz izgovorene rečenice vraća upit za pretragu: stanicu ako je spomenuta, inače broj linije. */
export function voiceQuery(transcript: string) {
  const words = transcript.toLowerCase().replace(/[.,!?]/g, ' ').split(/\s+/).filter(Boolean);
  let line = '';
  const stop: string[] = [];
  let inStop = false;
  for (const word of words) {
    const number = NUMBER_WORDS[word] ?? (/^\d{1,3}$/.test(word) ? word : '');
    if (number && !line) { line = number; continue; }
    if (PREPOSITIONS.has(word)) { inStop = true; continue; }
    if (inStop && !FILLER.has(word)) stop.push(word);
  }
  if (stop.length) return stop.map(stem).join(' ');
  if (line) return line;
  return words.filter(word => !FILLER.has(word) && !PREPOSITIONS.has(word)).join(' ');
}
