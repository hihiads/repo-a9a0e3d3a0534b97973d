/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_NATIVE_API_URL?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  /** Stadia Maps ključ za rezervnu podlogu karte, samo za Android/iOS build; stranica se prepoznaje po domeni */
  readonly VITE_STADIA_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
