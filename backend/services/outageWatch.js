// Prati ključne servise. Prekid duži od failAfterMs (servis može imati svoj) javi se jednom; kritični prekid zatvara stranicu
// dok se servis ne vrati. Vanjske radnje (mail, spremanje stanja) dolaze kao funkcije.
export function createOutageWatch({ services, failAfterMs, notify, setAutoClosed, autoClosed = false }) {
  const tracked = services.map(service => ({ ...service, since: null, alerted: false }));
  let auto = autoClosed;

  return async function check(now = Date.now()) {
    for (const service of tracked) {
      if (service.healthy()) {
        if (service.alerted) await notify(`${service.name}: vraćeno.`, service);
        Object.assign(service, { since: null, alerted: false });
        continue;
      }
      service.since ??= now;
      if (!service.alerted && now - service.since >= (service.failAfterMs ?? failAfterMs)) {
        service.alerted = true;
        const closing = service.critical ? ' Stranica se zatvara.' : '';
        await notify(`${service.name}: nema podataka od ${new Date(service.since).toISOString()}.${closing}`, service);
      }
    }

    const down = tracked.filter(service => service.critical && service.alerted).map(service => service.name);
    // Otvara samo stranicu koju je zatvorio watch; ručno zatvorenu ne dira
    if (down.length && !auto) {
      await setAutoClosed(true, down.join(', '));
      auto = true;
    } else if (!down.length && auto) {
      await setAutoClosed(false, '');
      auto = false;
    }
    return auto;
  };
}

// store: { readState, writeState, readSettings, saveSettings, audit }. Stanje se čita pri pokretanju,
// pa zatvaranje koje je watch napravio preživi restart. Ručno zatvorenu stranicu nikad ne otvara.
export async function startOutageWatch({ services, failAfterMs, notify, store }) {
  return createOutageWatch({
    services,
    failAfterMs,
    notify,
    autoClosed: await store.readState(),
    setAutoClosed: async (closed, reason) => {
      await store.saveSettings({ ...(await store.readSettings()), siteClosed: closed });
      await store.writeState(closed);
      await store.audit(closed ? 'site.auto-closed' : 'site.auto-reopened', reason);
    }
  });
}
