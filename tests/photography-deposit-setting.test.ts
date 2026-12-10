import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(new URL('../src/database/migrations/049_photography_deposit_and_received_amount.sql', import.meta.url), 'utf8');
const publicRoute = await readFile(new URL('../src/routes/public-settings.routes.ts', import.meta.url), 'utf8');
const adminRoute = await readFile(new URL('../src/routes/admin-settings.routes.ts', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/app.ts', import.meta.url), 'utf8');
const controller = await readFile(new URL('../src/controllers/settings.controller.ts', import.meta.url), 'utf8');

test('photography deposit setting uses a valid payment group and preserves existing values', () => {
  assert.match(migration, /'photography_deposit_percentage', '20', 'payment'/);
  assert.match(migration, /ON CONFLICT \(key\) DO NOTHING/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS actual_amount/);
  assert.doesNotMatch(migration, /'studio'/);
});

test('public photography deposit endpoint exposes only the shared setting read', () => {
  assert.match(app, /app\.use\('\/api\/settings', publicSettingsRoutes\)/);
  assert.match(publicRoute, /router\.get\('\/photography-deposit-percentage', getPhotographyDepositPercentage\)/);
  assert.doesNotMatch(publicRoute, /requireAuth|requireRole|router\.get\('\/'/);
  assert.match(adminRoute, /router\.use\(requireAuth\)/);
  assert.match(adminRoute, /router\.get\('\/photography-deposit-percentage', getPhotographyDepositPercentage\)/);
  assert.match(controller, /findSettingByKey\('photography_deposit_percentage'\)/);
});
