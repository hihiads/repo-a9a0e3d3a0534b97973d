const RAD = Math.PI / 180;

/** Položaj sunca (visina i azimut u radijanima, azimut od sjevera prema istoku); točnost ~1° je dovoljna za sjenčanje. */
export function sunPosition(date: Date, lat: number, lon: number) {
  const days = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const anomaly = (357.5291 + 0.98560028 * days) * RAD;
  const longitude = (280.459 + 0.98564736 * days) * RAD + (1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = 23.439 * RAD;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const hour = (280.46061837 + 360.98564736629 * days + lon) * RAD - ascension;
  const altitude = Math.asin(Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hour));
  const azimuth = Math.atan2(-Math.sin(hour), Math.tan(declination) * Math.cos(lat * RAD) - Math.sin(lat * RAD) * Math.cos(hour));
  return { altitude, azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI) };
}
