// Koju kartu otvoriti kad korisnik nije sam birao: 3D samo na uređajima koji je mogu glatko crtati i imaju dovoljno memorije.

export interface DevicePower {
  /** Naziv grafičke jedinice; null kad WebGL2 ne radi ili ga crta procesor */
  gpu: string | null;
  /** GB, samo Chromium preglednici */
  memory?: number;
  cores?: number;
  saveData?: boolean;
  slowNetwork?: boolean;
  reducedMotion?: boolean;
}

const WEAK_GPU = /Mali-(?:\d|T|G3|G5[127])|Adreno[^\d]*(?:[2-5]\d\d|6[01]\d)\b|PowerVR|SwiftShader|llvmpipe|Basic Render|Intel.*HD Graphics(?: [2-5]\d{3})?\b/i;

export function prefers3d({ gpu, memory, cores, saveData, slowNetwork, reducedMotion }: DevicePower) {
  if (gpu === null || saveData || slowNetwork || reducedMotion || WEAK_GPU.test(gpu)) return false;
  // Safari i Firefox ne javljaju memoriju, pa gledamo jezgre
  return memory === undefined ? (cores ?? 0) >= 4 : memory >= 8 && (cores ?? 0) >= 6;
}

function readGpu(): string | null {
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return null;
  }
}

/** Do 4 GB ili 4 jezgre: obična karta bez zgrada i s najmanje pločica u memoriji */
export const weakDevice = () => ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
/** Manja oštrina i manje 3D zgrada: svi mobiteli i slabija računala */
export const lightDevice = () => weakDevice() || window.matchMedia('(pointer: coarse)').matches;

export function devicePrefers3d() {
  const { deviceMemory, connection } = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };
  return prefers3d({
    gpu: readGpu(), memory: deviceMemory, cores: navigator.hardwareConcurrency, saveData: connection?.saveData,
    slowNetwork: /^(?:slow-)?[23]g$/.test(connection?.effectiveType ?? ''), reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches
  });
}
