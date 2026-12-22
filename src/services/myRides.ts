// Moje vožnje: vozila u koja je korisnik rekao da je ušao ("Vozim se ovim"), samo na ovom uređaju.
// Korisno kad nešto ostane u vozilu: ZET-u se javlja ZET ID i vrijeme vožnje.

const KEY = 'transit-my-rides';
const MAX_RIDES = 100;

export type Ride = { zetId: string; type: string; line: string; direction: string; model: string | null; at: number };

export function readRides(): Ride[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

export function addRide(ride: Ride) {
  const rides = [ride, ...readRides()].slice(0, MAX_RIDES);
  try { localStorage.setItem(KEY, JSON.stringify(rides)); } catch { /* storage full or unavailable */ }
  return rides;
}

export function clearRides() {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
