import { designAccess, createDesignCheckout } from '../services/designPayments.js';
import { isDev } from '../config/env.js';
import rateLimit from 'express-rate-limit';
import { dashboardCollection } from '../services/dashboard.js';
import { maxRareFollows } from '../services/rareVehicleAlerts.js';
import express from 'express';
import { body, validationResult } from 'express-validator';
import User from '../models/User.js';
import { hashPassword, verifyPassword, generateToken, hashToken } from '../utils/crypto.js';
import { verifyTurnstile } from '../middleware/turnstile.js';
import { requireAuth } from '../middleware/auth.js';
import { hasRareVehicleMail, sendParentalConsentEmail, sendPasswordResetEmail, sendVerificationEmail } from '../services/email.js';
import PendingRegistration from '../models/PendingRegistration.js';
import { randomBytes } from 'crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getRuntimeSettings, isAuthenticationEnabled } from '../config/runtimeSettings.js';
import { isNativeAppOrigin, requireTrustedOrigin } from '../config/origins.js';
import { asyncRoute, emailActionLimiter, heavyLimiter, oauthCallbackLimiter, oauthChallengeLimiter } from '../middleware/security.js';
import { deleteUserSessions } from '../services/authRuntime.js';
import { recordActivity } from '../services/activity.js';
import { deliverEmail } from '../services/deliverEmail.js';

// U produkciji se email šalje u pozadini da trajanje odgovora ne otkriva postoji li račun; u razvoju se čeka ishod
const deliver = task => deliverEmail(task, { wait: isDev });

const router = express.Router();
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const TERMS_VERSION = '2026-12-13-age-13';
const registrationMessage = 'Ako se račun može otvoriti ili treba dodatnu potvrdu, provjerite email.';
const verificationLifetime = 24 * 60 * 60 * 1000;
const [loginIpLimiter, loginEmailLimiter] = emailActionLimiter({ maxByIp: 5, maxByEmail: 5, skipSuccessfulRequests: true });

function sessionCookieOptions(req) {
  return {
    httpOnly: true,
    secure: !isDev,
    sameSite: isNativeAppOrigin(req.get('origin')) ? 'none' : 'lax'
  };
}

function emailLanguage(req) {
  const preferred = req.get('accept-language')?.split(',')[0].trim();
  if (!preferred || /^hr(?:[-;]|$)/i.test(preferred)) return 'hr';
  return /^cs(?:[-;]|$)/i.test(preferred) ? 'cs' : 'en';
}

async function deliverVerification(email, token, language) {
  try {
    return await sendVerificationEmail(email, token, language);
  } catch (error) {
    await User.updateOne({ email, emailVerificationToken: hashToken(token) }, {
      $set: { emailVerificationToken: null, emailVerificationExpires: null }
    });
    throw error;
  }
}

async function requestParentConsent({ email, guardianEmail, passwordHash = null, googleSubject = null, language }) {
  const token = generateToken();
  const tokenHash = hashToken(token);
  try {
    await PendingRegistration.updateOne({ email, expiresAt: { $lte: new Date() } }, {
      $set: {
        email, guardianEmail, passwordHash, googleSubject, tokenHash,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      }
    }, { upsert: true, runValidators: true });
  } catch (error) {
    if (error.code === 11000) return { message: registrationMessage };
    throw error;
  }
  const sent = await deliver(async () => {
    try {
      return await sendParentalConsentEmail(guardianEmail, token, language);
    } catch (error) {
      await PendingRegistration.deleteOne({ email, tokenHash });
      throw error;
    }
  });
  return {
    message: registrationMessage,
    ...(isDev ? { parentConsentRequired: true, ...(!sent ? { parentConsentToken: token } : {}) } : {})
  };
}

const tokenPattern = /^[a-f0-9]{64}$/;
const actionToken = () => body('token').isString().bail().matches(tokenPattern);
const emailInput = () => body('email').isString().bail().trim().isLength({ max: 255 }).isEmail().bail().normalizeEmail();
const newPassword = () => body('password').isString().bail().isLength({ min: 8, max: 128 })
  .withMessage('Lozinka mora imati između 8 i 128 znakova.');
const guardianEmailInput = when => body('guardianEmail').if(when)
  .isString().bail().trim().isLength({ max: 255 }).isEmail().bail().normalizeEmail()
  .withMessage('Unesite ispravnu email adresu roditelja ili skrbnika.');

const requireSetting = name => (req, res, next) => {
  if (!getRuntimeSettings()[name]) return res.status(403).json({ error: 'Ova značajka trenutačno nije dostupna.' });
  next();
};

const requireLogin = requireSetting('loginEnabled');
const requireRegistration = requireSetting('registrationEnabled');

function requireSession(req, res, next) {
  if (!isAuthenticationEnabled() || !req.session) return res.status(403).json({ error: 'Prijava trenutačno nije dostupna.' });
  next();
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(requireTrustedOrigin);

router.get('/status', (req, res) => res.json({ ...getRuntimeSettings(), authenticationActive: isAuthenticationEnabled() }));
router.get('/design-access', (req, res, next) => req.session?.userId ? requireAuth(req, res, next) : next(), asyncRoute(designAccess));
router.post('/design-checkout', requireLogin, requireAuth, rateLimit({
  windowMs: 60_000, limit: 5, keyGenerator: req => req.session.userId, standardHeaders: true, legacyHeaders: false
}), asyncRoute(createDesignCheckout));


router.post('/activity', asyncRoute(async (req, res) => {
  await recordActivity(req.ip, req.session, { agent: req.get('user-agent') || '', nativeApp: isNativeAppOrigin(req.get('origin')) });
  res.sendStatus(204);
}));

router.get('/providers', (req, res) => {
  const settings = getRuntimeSettings();
  const canSignIn = settings.loginEnabled || settings.registrationEnabled;
  res.json({
    google: canSignIn && settings.googleEnabled && Boolean(process.env.GOOGLE_CLIENT_ID),
    googleClientId: canSignIn && settings.googleEnabled ? process.env.GOOGLE_CLIENT_ID || null : null
  });
});

router.post('/oauth/challenge', requireSession,
  oauthChallengeLimiter,
  body('provider').isString().bail().equals('google'),
  body('intent').optional().isIn(['login', 'register']),
  asyncRoute(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: 'Provjerite podatke za Google prijavu.' });
    const { provider } = req.body;
    const intent = req.body.intent === 'register' ? 'register' : 'login';
    const settings = getRuntimeSettings();
    if (intent === 'register' && !settings.registrationEnabled) return res.status(403).json({ error: 'Registracija trenutačno nije dostupna.' });
    if (intent === 'login' && !settings.loginEnabled) return res.status(403).json({ error: 'Prijava trenutačno nije dostupna.' });
    if (!settings.googleEnabled || !process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).json({ error: 'Ova prijava trenutačno nije postavljena.' });
    }
    const challenge = { nonce: randomBytes(32).toString('base64url'), state: randomBytes(24).toString('base64url'), expires: Date.now() + 5 * 60 * 1000 };
    const existing = req.session.oauthChallenges?.[provider];
    const previousChallenges = Array.isArray(existing) ? existing : existing ? [existing] : [];
    req.session.oauthChallenges = {
      ...req.session.oauthChallenges,
      [provider]: [...previousChallenges.filter(item => item.expires > Date.now()), { ...challenge, intent }].slice(-5)
    };
    await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    res.json(challenge);
  })
);

router.post('/oauth/:provider',
  requireSession,
  oauthCallbackLimiter,
  body('idToken').isString().bail().isJWT(),
  body('intent').isString().bail().isIn(['login', 'register']),
  body('ageRange').optional().isIn(['13-15', '16+']),
  body('termsAccepted').optional().isBoolean(),
  guardianEmailInput((value, { req }) => req.body?.intent === 'register' && req.body.ageRange === '13-15'),
  async (req, res) => {
    const provider = req.params.provider;
    if (provider !== 'google') return res.status(404).json({ error: 'Nepoznata prijava.' });
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: 'Prijava nije uspjela. Pokušajte ponovno.' });

    let failureStage = 'Google token verification';
    try {
      if (!getRuntimeSettings().googleEnabled) return res.status(403).json({ error: 'Ova prijava trenutačno nije dostupna.' });
      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) return res.status(503).json({ error: 'Ova prijava trenutačno nije postavljena.' });
      const verified = await jwtVerify(req.body.idToken, googleKeys, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: clientId,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub', 'iat']
      });
      const claims = verified.payload;
      if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.email !== 'string' ||
          (claims.email_verified !== true && claims.email_verified !== 'true')) {
        console.warn('Google sign-in rejected:', { stage: 'token claims', reason: 'missing or unverified email' });
        return res.status(401).json({ error: 'Račun nije moguće potvrditi kod pružatelja prijave.' });
      }

      failureStage = 'OAuth challenge validation';
      const existing = req.session.oauthChallenges?.[provider];
      const challenges = Array.isArray(existing) ? existing : existing ? [existing] : [];
      const challenge = challenges.find(item => item.nonce === claims.nonce && item.expires >= Date.now());
      if (!challenge || challenge.intent !== req.body.intent) {
        console.warn('Google sign-in rejected:', {
          stage: 'OAuth challenge validation',
          reason: challenge ? 'intent mismatch' : 'nonce missing or expired',
          challengeCount: challenges.length
        });
        return res.status(401).json({ error: 'Prijava je istekla. Pokušajte ponovno.' });
      }
      req.session.oauthChallenges[provider] = challenges.filter(item => item.nonce !== challenge.nonce);
      await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));

      const intent = req.body.intent;
      const ageRange = intent === 'register' ? req.body.ageRange : '';
      const guardianEmail = intent === 'register' && ageRange === '13-15' ? req.body.guardianEmail : '';
      const termsAccepted = intent === 'register' && req.body.termsAccepted === true;
      if (intent === 'register' && (!termsAccepted || !['13-15', '16+'].includes(ageRange))) {
        return res.status(400).json({ error: 'Prihvatite uvjete i odaberite dobnu skupinu.' });
      }

      failureStage = 'account lookup';
      const email = claims.email.toLowerCase();
      if (ageRange === '13-15' && guardianEmail === email) return res.status(400).json({ error: 'Za roditeljsku potvrdu unesite email koji se razlikuje od Google emaila.' });
      let user = await User.findOne({ googleSubject: claims.sub });
      const settings = getRuntimeSettings();
      if (user) {
        if (!settings.loginEnabled || !user.emailVerified) {
          return res.status(403).json({ error: 'Prijava trenutačno nije dostupna.' });
        }
      } else {
        if (intent !== 'register' || !settings.registrationEnabled) {
          return res.status(404).json({ error: 'Google račun još nije registriran. Otvorite registraciju i prihvatite uvjete.' });
        }
        if (await User.exists({ email })) {
          return res.status(409).json({ error: 'Za ovu adresu koristite postojeći način prijave.' });
        }
        if (!email.endsWith('@gmail.com') && !(typeof claims.hd === 'string' && claims.hd)) {
          return res.status(403).json({ error: 'Za ovu adresu registrirajte se emailom i potvrdite poveznicu iz sandučića.' });
        }
        if (ageRange === '13-15') {
          const result = await requestParentConsent({ email, guardianEmail, googleSubject: claims.sub, language: emailLanguage(req) });
          return res.json(result);
        }
        if (ageRange !== '16+' || !termsAccepted) return res.status(400).json({ error: 'Registracija nije dovršena. Prihvatite uvjete i odaberite dobnu skupinu.' });
        failureStage = 'account creation';
        user = await User.create({
          email,
          emailVerified: true,
          googleSubject: claims.sub,
          passwordHash: await hashPassword(randomBytes(48).toString('hex')),
          ageRange,
          termsVersion: TERMS_VERSION,
          termsAcceptedAt: new Date()
        });
      }

      if (!getRuntimeSettings().loginEnabled) {
        return res.json({ message: 'Račun je kreiran. Prijava trenutačno nije dostupna.' });
      }

      const googleAuthenticatedAt = Date.now();
      failureStage = 'session creation';
      req.session.regenerate(error => {
        if (error) return res.status(500).json({ error: 'Prijava nije uspjela.' });
        if (isNativeAppOrigin(req.get('origin'))) req.session.cookie.sameSite = 'none';
        req.session.userId = user._id.toString();
        req.session.sessionVersion = user.sessionVersion || 0;
        req.session.googleAuthenticatedAt = googleAuthenticatedAt;
        req.session.authenticatedAt = googleAuthenticatedAt;
        req.session.save(saveError => {
          if (saveError) return res.status(500).json({ error: 'Prijava nije uspjela.' });
          res.json({ message: 'Prijavljeni ste.', user: { id: user._id, email: user.email, emailVerified: true } });
        });
      });
    } catch (error) {
      const invalidTokenCodes = new Set([
        'ERR_JWT_EXPIRED', 'ERR_JWT_CLAIM_VALIDATION_FAILED', 'ERR_JWT_INVALID',
        'ERR_JWT_NOT_YET_VALID', 'ERR_JWT_CLAIM_COMBINATION_FAILED', 'ERR_JWT_MISSING',
        'ERR_JWS_INVALID', 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED', 'ERR_JOSE_ALG_NOT_ALLOWED'
      ]);
      const invalidToken = invalidTokenCodes.has(error.code);
      console.error('Google sign-in failed:', { stage: failureStage, name: error.name, code: error.code });
      res.status(invalidToken ? 401 : 503).json({
        error: invalidToken ? 'Prijava nije uspjela. Pokušajte ponovno.' : 'Google prijava je privremeno nedostupna. Pokušajte ponovno.'
      });
    }
  }
);

// Registracija
router.post('/register',
  requireRegistration,
  emailInput(),
  emailActionLimiter({ maxByIp: 15, maxByEmail: 5 }),
  verifyTurnstile('register'),
  newPassword(),
  body('termsAccepted').custom(value => value === true).withMessage('Prihvatite uvjete korištenja za nastavak'),
  body('ageRange').isString().bail().isIn(['13-15', '16+']).withMessage('Odaberite dobnu skupinu'),
  guardianEmailInput((value, { req }) => req.body?.ageRange === '13-15'),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: errors.array()[0].msg });
    }

    const { email, password, ageRange, guardianEmail } = req.body;
    if (ageRange === '13-15' && guardianEmail === email) {
      return res.status(400).json({ error: 'Email skrbnika mora se razlikovati od emaila djeteta.' });
    }

    try {
      // Provjeri postoji li korisnik (vremenska konzistentnost da bi se spriječila enumeracija)
      const passwordHash = await hashPassword(password);
      const existingUser = await User.findOne({ email });

      if (existingUser) {
        if (!existingUser.emailVerified) {
          const token = generateToken();
          const result = await User.updateOne({
            _id: existingUser._id,
            emailVerified: false,
            $or: [{ emailVerificationExpires: null }, { emailVerificationExpires: { $lte: new Date() } }]
          }, {
            $set: { emailVerificationToken: hashToken(token), emailVerificationExpires: new Date(Date.now() + verificationLifetime) }
          });
          if (result.modifiedCount === 1) {
            const emailSent = await deliver(() => deliverVerification(email, token, emailLanguage(req)));
            if (isDev && !emailSent) {
              return res.status(202).json({ message: registrationMessage, verificationToken: token });
            }
          }
        }
        return res.status(202).json({ message: registrationMessage });
      }

      if (ageRange === '13-15') {
        const result = await requestParentConsent({ email, guardianEmail, passwordHash, language: emailLanguage(req) });
        return res.status(202).json(result);
      }

      // Generiraj verifikacijski token
      const verificationToken = generateToken();
      const hashedToken = hashToken(verificationToken);

      const user = new User({
        email,
        passwordHash,
        ageRange,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
        emailVerificationToken: hashedToken,
        emailVerificationExpires: new Date(Date.now() + verificationLifetime)
      });

      await user.save();

      const emailSent = await deliver(() => deliverVerification(email, verificationToken, emailLanguage(req)));
      res.status(202).json({
        message: registrationMessage,
        ...(isDev && !emailSent ? { verificationToken } : {})
      });
    } catch (error) {
      if (error.code === 11000) return res.status(202).json({ message: registrationMessage });
      console.error('Registration error:', error.name);
      res.status(500).json({ error: 'Greška pri registraciji' });
    }
  }
);

// Prijava
router.post('/login',
  requireLogin,
  requireSession,
  loginIpLimiter,
  emailInput(),
  verifyTurnstile('login'),
  loginEmailLimiter,
  body('password').isString().bail().isLength({ min: 1, max: 128 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: 'Neispravni podaci' });
    }

    const { email, password } = req.body;

    try {
      // Vremenska konzistentnost protiv enumeracije
      const user = await User.findOne({ email });

      if (!user) {
        // Dodaj lažnu hash provjeru da traje isto vremena
        await hashPassword('dummy-password').catch(() => {});
        return res.status(401).json({ error: 'Neispravni podaci' });
      }

      const isValid = await verifyPassword(password, user.passwordHash);

      if (!isValid) {
        return res.status(401).json({ error: 'Neispravni podaci' });
      }

      if (!user.emailVerified) {
        return res.status(403).json({ error: 'Potvrdite email adresu prije prijave.' });
      }

      // Regeneriraj sesiju za zaštitu od fiksacije
      req.session.regenerate((err) => {
        if (err) {
          console.error('Session regeneration error:', err.name);
          return res.status(500).json({ error: 'Greška pri prijavi' });
        }

        if (isNativeAppOrigin(req.get('origin'))) req.session.cookie.sameSite = 'none';
        req.session.userId = user._id.toString();
        req.session.sessionVersion = user.sessionVersion || 0;
        req.session.authenticatedAt = Date.now();
        req.session.save(saveError => {
          if (saveError) return res.status(500).json({ error: 'Greška pri prijavi' });
          res.json({
            message: 'Uspješna prijava',
            user: {
              id: user._id,
              email: user.email,
              emailVerified: user.emailVerified
            }
          });
        });
      });
    } catch (error) {
      console.error('Login error:', error.name);
      res.status(500).json({ error: 'Greška pri prijavi' });
    }
  }
);

// Odjava
router.post('/logout', (req, res) => {
  if (req.session) {
    req.session.destroy((err) => {
      if (err) {
        console.error('Logout error:', err.name);
        return res.status(500).json({ error: 'Greška pri odjavi' });
      }
      res.clearCookie('sessionId', sessionCookieOptions(req));
      res.json({ message: 'Uspješna odjava' });
    });
  } else {
    res.json({ message: 'Uspješna odjava' });
  }
});

router.post('/parent-consent', requireRegistration, actionToken(), body('consent').custom(value => value === true), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Poveznica nije ispravna ili je istekla.' });
  try {
    const tokenHash = hashToken(req.body.token);
    const pending = await PendingRegistration.findOne({ tokenHash, expiresAt: { $gt: new Date() } });
    if (!pending) return res.status(400).json({ error: 'Poveznica nije ispravna ili je istekla.' });
    if (await User.exists({ email: pending.email })) {
      return res.status(409).json({ error: 'Za ovu email adresu već postoji račun. Pokušajte se prijaviti.' });
    }
    const verificationToken = pending.googleSubject ? null : generateToken();
    const user = await User.create({
      email: pending.email,
      passwordHash: pending.passwordHash || await hashPassword(randomBytes(48).toString('hex')),
      ...(pending.googleSubject ? { googleSubject: pending.googleSubject } : {}),
      emailVerified: Boolean(pending.googleSubject),
      ageRange: '13-15',
      guardianEmail: pending.guardianEmail,
      guardianConsentAt: new Date(),
      termsVersion: pending.termsVersion,
      termsAcceptedAt: pending.termsAcceptedAt,
      ...(verificationToken ? { emailVerificationToken: hashToken(verificationToken), emailVerificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000) } : {})
    });
    if (verificationToken) {
      let sent;
      try {
        sent = await sendVerificationEmail(user.email, verificationToken, emailLanguage(req));
      } catch (error) {
        await user.deleteOne();
        throw error;
      }
      await PendingRegistration.deleteOne({ tokenHash });
      return res.json({ message: sent ? 'Suglasnost je potvrđena. Sada provjerite djetetov email kako biste dovršili registraciju.' : 'Suglasnost je potvrđena. Email djeteta treba potvrditi.', ...(!sent && isDev ? { verificationToken } : {}) });
    }
    await PendingRegistration.deleteOne({ tokenHash });
    res.json({ message: 'Suglasnost je potvrđena. Dijete se sada može prijaviti Google računom.' });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'Za ovu email adresu već postoji račun. Pokušajte se prijaviti.' });
    console.error('Parent consent error:', error.name);
    res.status(500).json({ error: 'Potvrda suglasnosti nije uspjela. Pokušajte ponovno.' });
  }
});

router.post('/parent-consent/preview', requireRegistration, actionToken(), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Poveznica nije ispravna ili je istekla.' });
  try {
    const pending = await PendingRegistration.findOne({ tokenHash: hashToken(req.body.token), expiresAt: { $gt: new Date() } }).select('email');
    if (!pending) return res.status(400).json({ error: 'Poveznica nije ispravna ili je istekla.' });
    res.json({ childEmail: pending.email });
  } catch (error) {
    res.status(500).json({ error: 'Nije moguće učitati zahtjev za suglasnost.' });
  }
});

// Dohvati trenutnog korisnika
// Pogađanje lozinke preko brisanja računa ograničeno je po računu, a ne samo po IP adresi
const deleteAccountLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 5, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => `delete-account:${req.session.userId}`,
  message: { error: 'Previše pokušaja. Pokušajte ponovno kasnije.' }
});

router.delete('/me', requireAuth, deleteAccountLimiter, heavyLimiter, async (req, res, next) => {
  try {
    const user = await User.findById(req.session.userId).select("passwordHash googleSubject");
    if (!user) return res.status(401).json({ error: 'Niste prijavljeni' });
    const { password } = req.body ?? {};
    const googleAge = Date.now() - req.session.googleAuthenticatedAt;
    const recentlySignedInWithGoogle = Boolean(user.googleSubject) && googleAge >= 0 && googleAge < 5 * 60_000;
    const confirmed = password === undefined || password === ''
      ? recentlySignedInWithGoogle
      : typeof password === 'string' && password.length <= 128 && await verifyPassword(password, user.passwordHash);
    const reauthError = 'Za brisanje potvrdite lozinku ili se ponovno prijavite putem Googlea.';
    if (!confirmed) return res.status(401).json({ error: reauthError });

    const removed = await User.deleteOne({ _id: user._id, passwordHash: user.passwordHash });
    if (removed.deletedCount !== 1) return res.status(401).json({ error: reauthError });
    await deleteUserSessions(req.session.userId);
    req.session.destroy(error => {
      if (error) return next(error);
      res.clearCookie('sessionId', sessionCookieOptions(req));
      res.json({ message: 'Račun i njegovi podaci su izbrisani.' });
    });
  } catch (error) {
    next(error);
  }
});

router.get('/me', requireLogin, requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.session.userId).select('-passwordHash -emailVerificationToken -passwordResetToken +jamModerator');

    if (!user) {
      return res.status(404).json({ error: 'Korisnik nije pronađen' });
    }

    res.json({
      user: {
        id: user._id,
        email: user.email,
        emailVerified: user.emailVerified,
        ...(user.jamModerator && { jamModerator: true }),
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    console.error('Get user error:', error.name);
    res.status(500).json({ error: 'Greška pri dohvaćanju korisnika' });
  }
});

const rareFollowLimiter = rateLimit({
  windowMs: 60_000, limit: 24, keyGenerator: req => req.session.userId, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Previše zahtjeva. Pokušajte kasnije.' }
});

router.get('/rare-follows', requireLogin, requireAuth, asyncRoute(async (req, res) => {
  const catalog = await dashboardCollection('dashboard_rare_vehicles');
  const [user, vehicles] = await Promise.all([
    User.findById(req.session.userId).select('emailVerified +rareVehicleFollows').lean(),
    catalog.find({ rare: true }, { projection: { model: 1 } }).sort({ model: 1 }).toArray()
  ]);
  if (!user?.emailVerified) return res.sendStatus(403);
  const follows = new Set((user.rareVehicleFollows ?? []).map(follow => follow.vehicleId));
  const options = vehicles.map(vehicle => ({ id: vehicle._id, model: vehicle.model, followed: follows.delete(vehicle._id), available: true }));
  for (const id of follows) options.push({ id, model: '', followed: true, available: false });
  res.json({ enabled: hasRareVehicleMail(), vehicles: options });
}));

router.put('/rare-follows/:id', requireLogin, requireAuth, rareFollowLimiter, asyncRoute(async (req, res) => {
  const id = req.params.id;
  const { language } = req.body ?? {};
  if (!/^\d{1,8}$/.test(id) || !['hr', 'en'].includes(language)) return res.sendStatus(400);
  if (!hasRareVehicleMail()) return res.status(503).json({ error: 'Obavijesti e-poštom trenutačno nisu dostupne.' });
  if (!await (await dashboardCollection('dashboard_rare_vehicles')).findOne({ _id: id, rare: true }, { projection: { _id: 1 } })) {
    return res.status(404).json({ error: 'Vozilo više nije u katalogu rijetkih vozila.' });
  }
  const userId = req.session.userId;
  const result = await User.updateOne({
    _id: userId, emailVerified: true, 'rareVehicleFollows.vehicleId': { $ne: id },
    $expr: { $lt: [{ $size: { $ifNull: ['$rareVehicleFollows', []] } }, maxRareFollows] }
  }, { $push: { rareVehicleFollows: { vehicleId: id, language } } });
  if (!result.modifiedCount && !await User.exists({ _id: userId, emailVerified: true, 'rareVehicleFollows.vehicleId': id })) {
    return res.status(409).json({ error: 'Možete pratiti najviše 10 rijetkih vozila.' });
  }
  res.json({ followed: true });
}));

router.delete('/rare-follows/:id', requireLogin, requireAuth, rareFollowLimiter, asyncRoute(async (req, res) => {
  if (!/^\d{1,8}$/.test(req.params.id)) return res.sendStatus(400);
  await User.updateOne({ _id: req.session.userId }, { $pull: { rareVehicleFollows: { vehicleId: req.params.id } } });
  res.json({ followed: false });
}));

// Verifikacija emaila
router.post('/verify-email',
  requireSession,
  actionToken(),
  body('password').isString().bail().isLength({ min: 1, max: 128 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: 'Neispravan token' });
    }

    try {
      const filter = () => ({
        emailVerificationToken: hashToken(req.body.token),
        emailVerificationExpires: { $gt: new Date() },
        emailVerified: false
      });
      const user = await User.findOne(filter()).select('passwordHash');
      if (!user || !await verifyPassword(req.body.password, user.passwordHash)) {
        return res.status(400).json({ error: 'Poveznica ili lozinka nije ispravna.' });
      }

      const result = await User.updateOne({ _id: user._id, ...filter(), passwordHash: user.passwordHash }, {
        $set: { emailVerified: true, emailVerificationToken: null, emailVerificationExpires: null }
      });
      if (result.modifiedCount !== 1) {
        return res.status(400).json({ error: 'Token je neispravan ili je istekao' });
      }

      res.json({ message: 'Email uspješno verificiran' });
    } catch (error) {
      console.error('Email verification error:', error.name);
      res.status(500).json({ error: 'Greška pri verifikaciji' });
    }
  }
);

// Zahtjev za reset lozinke
router.post('/forgot-password',
  requireLogin,
  emailInput(),
  emailActionLimiter({ maxByIp: 15, maxByEmail: 5 }),
  verifyTurnstile('forgot_password'),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      // Uvijek vrati uspjeh protiv enumeracije
      return res.json({ message: 'Ako račun postoji, poslat će se email s uputama.' });
    }

    const { email } = req.body;

    try {
      const resetToken = generateToken();
      const hashedToken = hashToken(resetToken);
      const user = await User.findOneAndUpdate({
        email,
        emailVerified: true,
        $or: [{ passwordResetExpires: null }, { passwordResetExpires: { $lte: new Date() } }]
      }, {
        $set: { passwordResetToken: hashedToken, passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000) }
      }).select('_id');

      if (user) {
        const language = emailLanguage(req);
        const emailSent = await deliver(async () => {
          try {
            return await sendPasswordResetEmail(email, resetToken, language);
          } catch (error) {
            await User.updateOne({ _id: user._id, passwordResetToken: hashedToken }, {
              $set: { passwordResetToken: null, passwordResetExpires: null }
            });
            throw error;
          }
        });
        if (isDev && !emailSent) {
          return res.json({ message: 'Lokalni SMTP nije postavljen.', resetToken });
        }
      }

      // Uvijek vrati uspjeh protiv enumeracije
      res.json({ message: 'Ako račun postoji, poslat će se email s uputama.' });
    } catch (error) {
      console.error('Forgot password error:', error.name);
      res.json({ message: 'Ako račun postoji, poslat će se email s uputama.' });
    }
  }
);

// Reset lozinke
router.post('/reset-password',
  requireLogin,
  actionToken(),
  newPassword(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: errors.array()[0].msg });
    }

    const { token, password } = req.body;
    try {
      const hashedToken = hashToken(token);
      const resetFilter = () => ({ passwordResetToken: hashedToken, passwordResetExpires: { $gt: new Date() } });
      const user = await User.exists(resetFilter());
      if (!user) return res.status(400).json({ error: 'Token je neispravan ili je istekao' });

      const passwordHash = await hashPassword(password);
      const result = await User.updateOne({ _id: user._id, ...resetFilter() }, {
        $set: { passwordHash, passwordResetToken: null, passwordResetExpires: null },
        $inc: { sessionVersion: 1 }
      });
      if (result.modifiedCount !== 1) return res.status(400).json({ error: 'Token je neispravan ili je istekao' });

      res.json({ message: 'Lozinka uspješno promijenjena. Prijavite se s novom lozinkom.' });
    } catch (error) {
      console.error('Reset password error:', error.name);
      res.status(500).json({ error: 'Greška pri promjeni lozinke' });
    }
  }
);

export default router;
