/** "5 minuta", "2 minute", "1 minutu" (za čitanje naglas: 1 minutu, 2–4 minute, inače minuta; 11–14 su uvijek minuta) */
export function croatianMinutes(count: number) {
  const last = count % 10, lastTwo = count % 100;
  return `${count} ${last === 1 && lastTwo !== 11 ? 'minutu' : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? 'minute' : 'minuta'}`;
}
