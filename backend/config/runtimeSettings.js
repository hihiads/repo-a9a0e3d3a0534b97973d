import { isDev } from './env.js';
import { mkdir, readFile, rename, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';

// U produkciji izvan mape aplikacije: objava nove verzije je briše, pa bi se isključena registracija sama ponovno uključila
const settingsFile = process.env.ADMIN_SETTINGS_FILE || (isDev
  ? join(process.cwd(), 'backend', 'data', 'runtime-settings.json') : join(homedir(), 'transitly-cache', 'runtime-settings.json'));
let settings = {
  loginEnabled: process.env.AUTH_LOGIN_ENABLED !== 'false',
  registrationEnabled: process.env.AUTH_REGISTRATION_ENABLED !== 'false',
  googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID) && process.env.AUTH_GOOGLE_ENABLED !== 'false'
};

export function getRuntimeSettings() {
  return { ...settings };
}

export function isAuthenticationEnabled() {
  return settings.loginEnabled || settings.registrationEnabled;
}

export async function loadRuntimeSettings() {
  try {
    const stored = JSON.parse(await readFile(settingsFile, 'utf8'));
    if (typeof stored.loginEnabled !== 'boolean' || typeof stored.registrationEnabled !== 'boolean') {
      throw new Error('Neispravne postavke administratora');
    }
    settings = {
      loginEnabled: stored.loginEnabled,
      registrationEnabled: stored.registrationEnabled,
      googleEnabled: typeof stored.googleEnabled === 'boolean' ? stored.googleEnabled : Boolean(process.env.GOOGLE_CLIENT_ID)
    };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return getRuntimeSettings();
}

export async function saveRuntimeSettings(next) {
  const contents = JSON.stringify(next, null, 2);
  await mkdir(dirname(settingsFile), { recursive: true });
  const temporaryFile = `${settingsFile}.${randomUUID()}.tmp`;
  await writeFile(temporaryFile, contents, { mode: 0o600 });
  await rename(temporaryFile, settingsFile);
  settings = { ...next };
  return getRuntimeSettings();
}

export function missingAuthenticationEnvironment() {
  const missing = ['MONGODB_URI', 'ADMIN_PANEL_PASSWORD', 'SESSION_SECRET'].filter(key => !process.env[key]);
  if (!isDev) {
    const secrets = ['SESSION_SECRET', 'PASSWORD_PEPPER'];
    for (const key of secrets) {
      const value = process.env[key];
      if (!value || value.length < 32 || value.startsWith('replace-with-') ||
          value === process.env.ADMIN_PANEL_PASSWORD || secrets.some(other => other !== key && value === process.env[other])) {
        if (!missing.includes(key)) missing.push(key);
      }
    }
  }
  return missing;
}
