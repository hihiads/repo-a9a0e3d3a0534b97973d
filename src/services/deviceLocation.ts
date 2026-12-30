import { Geolocation } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';

export interface DeviceCoordinates {
  latitude: number;
  longitude: number;
}

export interface DevicePosition {
  coords: DeviceCoordinates;
}

export interface DevicePositionError {
  code: number;
  PERMISSION_DENIED: number;
}

const permissionDeniedCode = 1;

export function getDevicePosition(
  success: (position: DevicePosition) => void,
  failure: (error: DevicePositionError) => void,
  options: PositionOptions
) {
  if (!Capacitor.isNativePlatform()) {
    if (!navigator.geolocation) {
      failure({ code: 2, PERMISSION_DENIED: permissionDeniedCode });
      return;
    }
    navigator.geolocation.getCurrentPosition(success as PositionCallback, failure as PositionErrorCallback, options);
    return;
  }

  void (async () => {
    const permissions = await Geolocation.requestPermissions();
    if (permissions.location !== 'granted' && permissions.coarseLocation !== 'granted') {
      failure({ code: permissionDeniedCode, PERMISSION_DENIED: permissionDeniedCode });
      return;
    }
    const position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: options.enableHighAccuracy,
      timeout: options.timeout,
      maximumAge: options.maximumAge
    });
    success({ coords: { latitude: position.coords.latitude, longitude: position.coords.longitude } });
  })().catch(() => failure({ code: 2, PERMISSION_DENIED: permissionDeniedCode }));
}

/** Lokacija bez novog upita za dozvolu: svježa ako je dozvola već dana, inače zadnja poznata iz karte */
export async function quietLocation(fallback?: [number, number]): Promise<[number, number] | undefined> {
  try {
    const permission = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (permission?.state === 'granted') {
      return await new Promise(resolve => navigator.geolocation.getCurrentPosition(
        position => resolve([position.coords.latitude, position.coords.longitude]), () => resolve(fallback),
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 30_000 }));
    }
  } catch { /* preglednik bez Permissions API-ja */ }
  return fallback;
}
