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

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/**
 * HTML e-mail u Transitly izgledu: tablice i inline stilovi, jer klijenti (Gmail, Outlook) ne čitaju <style> pouzdano.
 * Svi tekstovi se escapiraju; `url` je već provjerena adresa.
 */
export function renderEmail({ language = 'hr', title, intro, button, note }) {
  const lang = ['en', 'cs'].includes(language) ? language : 'hr';
  const tagline = pick(language, 'Javni prijevoz uživo', 'Public transport, live', 'Veřejná doprava živě');
  const fallback = pick(language, 'Ako gumb ne radi, otvorite ovu poveznicu:', 'If the button does not work, open this link:', 'Pokud tlačítko nefunguje, otevřete tento odkaz:');
  const cta = button ? `
          <tr><td style="padding:8px 32px 8px">
            <a href="${escapeHtml(button.url)}" style="display:inline-block;background:#a9f0d1;color:#102638;font-weight:700;font-size:16px;text-decoration:none;padding:13px 26px;border-radius:12px">${escapeHtml(button.label)}</a>
          </td></tr>
          <tr><td style="padding:14px 32px 0;font-size:12px;line-height:18px;color:#64748b">${escapeHtml(fallback)}<br><a href="${escapeHtml(button.url)}" style="color:#0f766e;word-break:break-all">${escapeHtml(button.url)}</a></td></tr>` : '';
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f7f6;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#102638">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f7f6;padding:28px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(22,45,58,0.10)">
        <tr><td style="background:#102638;padding:20px 32px">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="width:40px;vertical-align:middle"><img src="https://transitly.eu/icons/icon-192.png" width="40" height="40" alt="Transitly" style="display:block;width:40px;height:40px;border:0;border-radius:10px"></td>
            <td style="padding-left:12px;color:#ffffff"><div style="font-size:18px;font-weight:700">Transitly</div><div style="font-size:12px;color:#a9f0d1">${escapeHtml(tagline)}</div></td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:28px 32px 6px;font-size:22px;line-height:28px;font-weight:700">${escapeHtml(title)}</td></tr>
        <tr><td style="padding:6px 32px 18px;font-size:15px;line-height:23px;color:#334155">${escapeHtml(intro)}</td></tr>${cta}
        ${note ? `<tr><td style="padding:22px 32px 0;font-size:13px;line-height:20px;color:#64748b">${escapeHtml(note)}</td></tr>` : ''}
        <tr><td style="padding:26px 32px 26px"><div style="border-top:1px solid #e2e8f0;padding-top:14px;font-size:12px;color:#94a3b8">Transitly · <a href="https://transitly.eu" style="color:#94a3b8">transitly.eu</a></div></td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

async function send(to, subject, link, action, language, intro) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SMTP_FROM || !process.env.APP_BASE_URL) {
    if (isDev) return false;
    throw new Error('SMTP nije konfiguriran');
  }
  const destination = new URL(link, process.env.APP_BASE_URL);
  if (!isDev && destination.protocol !== 'https:') {
    throw new Error('Production email links require HTTPS');
  }
  const url = destination.toString();
  const expiry = pick(language,
    'Veza vrijedi ograničeno vrijeme. Ako niste zatražili ovu poruku, zanemarite je.',
    'This link expires. If you did not request this email, you can ignore it.',
    'Odkaz má omezenou platnost. Pokud jste o tento e-mail nežádali, můžete ho ignorovat.');
  await transporter().sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject,
    text: `${intro}\n\n${action}: ${url}\n\n${expiry}`,
    html: renderEmail({ language, title: subject, intro, button: { label: action, url }, note: expiry })
  });
  return true;
}

/** Tekst na jeziku korisnika: hrvatski, engleski ili češki (praška stranica). */
const pick = (language, hr, en, cs) => language === 'en' ? en : language === 'cs' ? cs : hr;

export const sendVerificationEmail = (to, token, language) => send(
  to,
  pick(language, 'Potvrdite Transitly račun', 'Verify your Transitly account', 'Potvrďte svůj účet Transitly'),
  `/verify-email#token=${encodeURIComponent(token)}`,
  pick(language, 'Potvrdi email', 'Verify email', 'Potvrdit e-mail'),
  language,
  pick(language, 'Dobrodošli u Transitly! Potvrdite email adresu i račun je spreman: omiljene linije, praćenje polazaka i obavijesti.',
    'Welcome to Transitly! Verify your email address and your account is ready: favourite lines, tracked departures and alerts.',
    'Vítejte v Transitly! Potvrďte svou e-mailovou adresu a účet je připraven: oblíbené linky, sledované odjezdy a upozornění.')
);
export const sendPasswordResetEmail = (to, token, language) => send(
  to,
  pick(language, 'Promjena lozinke za Transitly', 'Reset your Transitly password', 'Obnovení hesla k Transitly'),
  `/reset-password#token=${encodeURIComponent(token)}`,
  pick(language, 'Postavi novu lozinku', 'Set a new password', 'Nastavit nové heslo'),
  language,
  pick(language, 'Zatražena je nova lozinka za vaš Transitly račun. Odaberite novu lozinku preko gumba ispod.',
    'A new password was requested for your Transitly account. Choose a new one with the button below.',
    'Bylo požádáno o nové heslo k vašemu účtu Transitly. Nové heslo nastavíte tlačítkem níže.')
);

export const sendParentalConsentEmail = (to, token, language) => send(
  to,
  pick(language, 'Potvrda roditelja/skrbnika za Transitly', 'Parental consent for Transitly', 'Souhlas rodiče/zákonného zástupce pro Transitly'),
  `/confirm-parent#token=${encodeURIComponent(token)}`,
  pick(language, 'Potvrdi suglasnost', 'Give consent', 'Potvrdit souhlas'),
  language,
  pick(language, 'Vaše dijete (13–15 godina) želi otvoriti Transitly račun. Račun se otvara tek kad roditelj ili skrbnik potvrdi suglasnost.',
    'Your child (aged 13–15) would like to open a Transitly account. It opens only once a parent or guardian gives consent.',
    'Vaše dítě (13–15 let) si chce založit účet Transitly. Účet se otevře až po souhlasu rodiče nebo zákonného zástupce.')
);

// Obavijest o prekidu usluge: šalje se s SMTP_FROM (no-reply) na OPS_ALERT_EMAIL ili zadani `to`
export async function sendOpsAlert(subject, text, to = process.env.OPS_ALERT_EMAIL || 'tranistly.zagreb@gmail.com') {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SMTP_FROM) return false;
  await transporter({ connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000 }).sendMail({
    from: process.env.SMTP_FROM,
    to,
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
    text: `${message}\n\n${new URL('/', process.env.APP_BASE_URL)}\n${instructions}`,
    html: renderEmail({
      language, title: english ? 'Rare vehicle spotted' : 'Rijetko vozilo u prometu', intro: message,
      button: { label: english ? 'Open Transitly' : 'Otvori Transitly', url: new URL('/', process.env.APP_BASE_URL).toString() },
      note: instructions
    })
  });
}
