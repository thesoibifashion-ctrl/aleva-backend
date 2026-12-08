import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const authService = await readFile(new URL('../src/services/auth.service.ts', import.meta.url), 'utf8');
const authController = await readFile(new URL('../src/controllers/auth.controller.ts', import.meta.url), 'utf8');
const authRoutes = await readFile(new URL('../src/routes/auth.routes.ts', import.meta.url), 'utf8');
const authMiddleware = await readFile(new URL('../src/middleware/auth.ts', import.meta.url), 'utf8');
const envConfig = await readFile(new URL('../src/config/env.ts', import.meta.url), 'utf8');

test('email and Google sign-in issue seven-day access-only sessions with the existing JWT claims', () => {
  assert.match(authService, /const ACCESS_TOKEN_EXPIRES_IN = '7d'/);
  assert.match(authService, /jwt\.sign\(\{ role: user\.role \}/);
  assert.match(authService, /subject: user\.id/);
  assert.match(authService, /expiresIn: ACCESS_TOKEN_EXPIRES_IN/);
  assert.match(authService, /return \{ accessToken: createAccessToken\(user\), tokenType: 'Bearer', expiresIn: ACCESS_TOKEN_EXPIRES_IN, user \}/);
  assert.doesNotMatch(authService, /refresh-token\.repository|refreshToken|rotateSession/);
});

test('Aleva auth routes do not expose refresh and logout does not claim token revocation', () => {
  assert.doesNotMatch(authRoutes, /router\.post\('\/refresh'/);
  assert.match(authRoutes, /router\.post\('\/logout'/);
  assert.match(authController, /sendSuccess\(res, 'Signed out'\)/);
  assert.doesNotMatch(authController, /refresh_token|logoutSession|rotateSession/);
});

test('protected endpoints continue to require Bearer JWTs and existing role checks', () => {
  assert.match(authMiddleware, /startsWith\('Bearer '\)/);
  assert.match(authMiddleware, /resolveUserFromToken/);
  assert.match(authMiddleware, /hasRoleAtLeast/);
  assert.match(authService, /algorithms: \['HS256'\]/);
  assert.match(authService, /Invalid or expired token/);
});

test('refresh-token environment settings are no longer read by app configuration', () => {
  assert.doesNotMatch(envConfig, /JWT_EXPIRES_IN|REFRESH_TOKEN_EXPIRES_IN|REFRESH_TOKEN_ROTATION_GRACE_PERIOD_SECONDS|REFRESH_COOKIE_SAME_SITE/);
});
