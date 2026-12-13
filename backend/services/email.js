import { isDev } from '../config/env.js';
import nodemailer from 'nodemailer';

const transporter = (options = {}) => nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT) === 465,
  requireTLS: !isDev,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  disableFileAccess: true,
  disableUrlAccess: true,
  ...options
});

async function send(to, subject, link, action, language) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SMTP_FROM || !process.env.APP_BASE_URL) {
    if (isDev) return false;
    throw new Error('SMTP nije konfiguriran');
  }
  const destination = new URL(link, process.env.APP_BASE_URL);
  if (!isDev && destination.protocol !== 'https:') {
    throw new Error('Production email links require HTTPS');
  }
  const url = destination.toString();
  const next = pick(language, 'Nastavi', 'Continue', 'Pokračovat');
  const expiry = pick(language,
    'Veza vrijedi ograničeno vrijeme. Ako niste zatražili ovu poruku, zanemarite je.',
    'This link expires. If you did not request this email, you can ignore it.',
    'Odkaz má omezenou platnost. Pokud jste o tento e-mail nežádali, můžete ho ignorovat.');
  await transporter().sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject,
    text: `${action}: ${url}`,
    html: `<div lang="${['en', 'cs'].includes(language) ? language : 'hr'}"><p>${action}</p><p><a href="${url}">${next}</a></p><p>${expiry}</p></div>`
  });
  return true;
}

/** Tekst na jeziku korisnika: hrvatski, engleski ili češki (praška stranica). */
const pick = (language, hr, en, cs) => language === 'en' ? en : language === 'cs' ? cs : hr;

export const sendVerificationEmail = (to, token, language) => send(
  to,
  pick(language, 'Potvrdite Transitly račun', 'Verify your Transitly account', 'Potvrďte svůj účet Transitly'),
  `/verify-email#token=${encodeURIComponent(token)}`,
  pick(language, 'Potvrdite email adresu', 'Verify your email address', 'Potvrďte svou e-mailovou adresu'),
  language
);
export const sendPasswordResetEmail = (to, token, language) => send(
  to,
  pick(language, 'Promjena lozinke za Transitly', 'Reset your Transitly password', 'Obnovení hesla k Transitly'),
  `/reset-password#token=${encodeURIComponent(token)}`,
  pick(language, 'Promijenite lozinku', 'Reset your password', 'Změňte své heslo'),
  language
);

export const sendParentalConsentEmail = (to, token, language) => send(
  to,
  pick(language, 'Potvrda roditelja/skrbnika za Transitly', 'Parental consent for Transitly', 'Souhlas rodiče/zákonného zástupce pro Transitly'),
  `/confirm-parent#token=${encodeURIComponent(token)}`,
  pick(language, 'Potvrdite da dopuštate djetetu korištenje Transitlyja', 'Confirm that your child may use Transitly', 'Potvrďte, že dítěti povolujete používat Transitly'),
  language
);

// Obavijest o prekidu usluge: šalje se s SMTP_FROM (no-reply) na OPS_ALERT_EMAIL
export async function sendOpsAlert(subject, text) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SMTP_FROM) return false;
  await transporter({ connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000 }).sendMail({
    from: process.env.SMTP_FROM,
    to: process.env.OPS_ALERT_EMAIL || 'tranistly.zagreb@gmail.com',
    subject,
    text
  });
  return true;
}

export function hasRareVehicleMail() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SMTP_FROM) return false;
  try {
    const base = new URL(process.env.APP_BASE_URL);
    return base.protocol === 'https:' || (isDev && base.protocol === 'http:');
  } catch {
    return false;
  }
}

export async function sendRareVehicleEmail(to, vehicle, language) {
  const english = language === 'en';
  const fallback = english ? 'A rare vehicle' : 'Rijetko vozilo';
  const label = `${vehicle.model || fallback} · ZET ID ${vehicle.zetId}`;
  const message = english ? `${label} was seen on route ${vehicle.line}.` : `${label} zabilježeno je na liniji ${vehicle.line}.`;
  const instructions = english
    ? 'Open the Transitly vehicle search to manage the vehicles you follow.'
    : 'U Transitly pretrazi vozila možeš upravljati vozilima koja pratiš.';
  await transporter({ connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000 }).sendMail({
    from: process.env.SMTP_FROM,
    to: { address: to },
    subject: english ? 'Rare vehicle spotted · Transitly' : 'Rijetko vozilo u prometu · Transitly',
    text: `${message}\n\n${new URL('/', process.env.APP_BASE_URL)}\n${instructions}`
  });
}
