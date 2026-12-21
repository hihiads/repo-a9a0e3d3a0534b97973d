/** Božićno razdoblje: od 1. prosinca do 6. siječnja po zagrebačkom datumu. */
export function christmasSeason(now = new Date()) {
  const [, month, day] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zagreb', dateStyle: 'short' }).format(now).split('-').map(Number);
  return month === 12 || (month === 1 && day <= 6);
}
