import 'dotenv/config';

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

const studioAdditionalPhotoRate = Number(process.env['STUDIO_ADDITIONAL_PHOTO_RATE'] ?? '3000');
if (!Number.isFinite(studioAdditionalPhotoRate) || studioAdditionalPhotoRate < 0) {
  throw new Error('STUDIO_ADDITIONAL_PHOTO_RATE must be a finite non-negative number');
}
const googleCalendarTokenEncryptionKey = process.env['GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY'] ?? '';
if (googleCalendarTokenEncryptionKey && (!/^[A-Za-z0-9+/]{43}=$/.test(googleCalendarTokenEncryptionKey)
  || Buffer.from(googleCalendarTokenEncryptionKey, 'base64').length !== 32)) {
  throw new Error('GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
}
const refreshTokenRotationGracePeriodSeconds = Number(process.env['REFRESH_TOKEN_ROTATION_GRACE_PERIOD_SECONDS'] ?? '30');
if (!Number.isInteger(refreshTokenRotationGracePeriodSeconds) || refreshTokenRotationGracePeriodSeconds < 0) {
  throw new Error('REFRESH_TOKEN_ROTATION_GRACE_PERIOD_SECONDS must be a non-negative integer');
}

export const env = {
  port: parseInt(process.env['PORT'] ?? '5000', 10),
  nodeEnv: process.env['NODE_ENV'] ?? 'development',
  studioTimeZone: process.env['STUDIO_TIME_ZONE'] ?? 'Africa/Lagos',
  studioAdditionalPhotoRate,

  databaseUrl: requireEnv('DATABASE_URL'),
  databaseSsl: process.env['DATABASE_SSL'] === 'true',
  jwtSecret: requireEnv('JWT_SECRET'),
  jwtExpiresIn: process.env['JWT_EXPIRES_IN'] ?? '15m',
  refreshTokenExpiresIn: process.env['REFRESH_TOKEN_EXPIRES_IN'] ?? '30d',
  refreshTokenRotationGracePeriodSeconds,
  refreshCookieSameSite: (process.env['REFRESH_COOKIE_SAME_SITE'] ?? 'lax') as 'strict' | 'lax' | 'none',

  googleClientId: requireEnv('GOOGLE_CLIENT_ID'),
  googleClientSecret: requireEnv('GOOGLE_CLIENT_SECRET'),
  googleOAuthRedirectUri: requireEnv('GOOGLE_OAUTH_REDIRECT_URI'),
  googleCalendarOAuthRedirectUri: process.env['GOOGLE_CALENDAR_OAUTH_REDIRECT_URI'] ?? '',
  googleCalendarTokenEncryptionKey,
  studioGoogleCalendarId: process.env['STUDIO_GOOGLE_CALENDAR_ID'] ?? 'alevastudiosbykamdi@gmail.com',
  googleOAuthStateSecret: requireEnv('GOOGLE_OAUTH_STATE_SECRET'),

  frontendUrl: requireEnv('FRONTEND_URL').replace(/\/+$/, ''),
  adminUrl: requireEnv('ADMIN_URL'),
  liveUrl: requireEnv('LIVE_URL'),

  resendApiKey: requireEnv('RESEND_API_KEY'),
  resendFromEmail: requireEnv('RESEND_FROM_EMAIL'),
  notificationEmail: process.env['NOTIFICATION_EMAIL'] ?? '',

  paystackSecretKey: requireEnv('PAYSTACK_SECRET_KEY'),

  get isProduction() {
    return this.nodeEnv === 'production';
  },
} as const;
