/** Ponavlja zadatak samo dok je kartica vidljiva, a pri povratku ga odmah pokrene. Vraća funkciju za prekid. */
export function pollVisible(task: () => void, ms: number) {
  const run = () => { if (!document.hidden) task(); };
  const timer = window.setInterval(run, ms);
  document.addEventListener('visibilitychange', run);
  return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', run); };
}
