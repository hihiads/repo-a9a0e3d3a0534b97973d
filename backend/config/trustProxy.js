import { BlockList, isIP } from 'node:net';

// Aplikacija je iza Rendera, a ispred njega je Cloudflare. Sa samo `trust proxy = 1` Express bi kao IP klijenta
// uzeo Cloudflareovu rubnu adresu, pa bi svi korisnici dijelili ograničenja (npr. pet neuspjelih prijava zaključalo
// bi prijavu svima) i zapisivala bi se krivi IP. Zato se, osim izravnih proxyja, preskaču i adrese iz Cloudflareovih
// objavljenih raspona (https://www.cloudflare.com/ips/). Zahtjev koji zaobiđe Cloudflare nema u lancu tu adresu pa mu
// se lažno zaglavlje X-Forwarded-For i dalje ignorira.
const cloudflareRanges = [
  ['173.245.48.0', 20], ['103.21.244.0', 22], ['103.22.200.0', 22], ['103.31.4.0', 22], ['141.101.64.0', 18],
  ['108.162.192.0', 18], ['190.93.240.0', 20], ['188.114.96.0', 20], ['197.234.240.0', 22], ['198.41.128.0', 17],
  ['162.158.0.0', 15], ['104.16.0.0', 13], ['104.24.0.0', 14], ['172.64.0.0', 13], ['131.0.72.0', 22],
  ['2400:cb00::', 32, 'ipv6'], ['2606:4700::', 32, 'ipv6'], ['2803:f800::', 32, 'ipv6'], ['2405:b500::', 32, 'ipv6'],
  ['2405:8100::', 32, 'ipv6'], ['2a06:98c0::', 29, 'ipv6'], ['2c0f:f248::', 32, 'ipv6']
];

const cloudflare = new BlockList();
for (const [network, prefix, family = 'ipv4'] of cloudflareRanges) cloudflare.addSubnet(network, prefix, family);

// S ove adrese stižu zahtjevi tuđih Workera: tko ga pokrene, sam piše ostatak zaglavlja, pa je to klijent, a ne proxy
const workers = new BlockList();
workers.addSubnet('2a06:98c0:3600::', 48, 'ipv6');

export function isCloudflareAddress(address) {
  const plain = String(address ?? '').replace(/^::ffff:/i, '');
  const version = isIP(plain);
  return version !== 0 && cloudflare.check(plain, version === 4 ? 'ipv4' : 'ipv6') && !(version === 6 && workers.check(plain, 'ipv6'));
}

/**
 * Iza Cloudflare Tunnela (aplikacija sluša samo na ovom računalu) posjetitelja točno imenuje CF-Connecting-IP. X-Forwarded-For
 * ondje nije dovoljan: tko dolazi kroz WARP i sam ima Cloudflareovu adresu, pa bi se preskočila i vrijedilo bi ono što je sam upisao.
 */
export function visitorFromTunnel(req, res, next) {
  const address = req.headers['cf-connecting-ip'], local = /^(?:::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress ?? '');
  if (local && isIP(address ?? '')) req.headers['x-forwarded-for'] = address;
  next();
}

/**
 * Funkcija za Express `trust proxy`. `hops` je broj proxyja koji su izravno ispred aplikacije (Render = 1).
 * Uz njih se preskaču samo Cloudflareove adrese, a prva adresa izvan toga je klijent.
 */
export function createTrustProxy(hops, { cloudflare: trustCloudflare = true } = {}) {
  return (address, index) => index < hops || (hops > 0 && trustCloudflare && isCloudflareAddress(address));
}
