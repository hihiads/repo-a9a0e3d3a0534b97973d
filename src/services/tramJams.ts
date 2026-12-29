import type { TramJam } from '../types';
import { t } from './i18n';

export const jamLabel = (jam: TramJam) => t("Zastoj · {0} min", jam.minutes);

/** Što se zna o zastoju; isti tekst na 2D i 3D karti */
export const jamTexts = (jam: TramJam) => [t("Zastoj tramvaja"), t("Linije: {0}", jam.lines.join(', ')), t("Tramvaja koji stoje: {0}", jam.trams),
  t("Stoje već {0} min", jam.minutes), t("Procjena Transitlyja iz GPS-a, nije ZET-ova obavijest.")];
