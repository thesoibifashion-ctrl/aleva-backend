import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const service = await readFile(new URL('../src/services/studio-paystack.service.ts', import.meta.url), 'utf8');
const environment = await readFile(new URL('../src/config/env.ts', import.meta.url), 'utf8');
const environmentExample = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
const cartService = await readFile(new URL('../src/services/paystack.service.ts', import.meta.url), 'utf8');

test('Studio Paystack initialization requires and sends the configured redirect URL', () => {
  assert.match(environment, /paystackRedirectUrl: process\.env\['PAYSTACK_REDIRECT_URL'\] \?\? ''/);
  assert.match(service, /if \(!env\.paystackRedirectUrl\)[\s\S]*?Missing required environment variable: PAYSTACK_REDIRECT_URL/);
  assert.match(service, /callback_url: env\.paystackRedirectUrl/);
  assert.match(service, /authorizationUrl: result\.authorization_url/);
  assert.match(environmentExample, /PAYSTACK_REDIRECT_URL=https:\/\/aleva-frontend\.netlify\.app\/payment\/paystack\/callback/);
});

test('Studio callback configuration does not change the cart Paystack initialization', () => {
  assert.match(cartService, /callback_url: `\$\{env\.frontendUrl\}\/checkout`/);
  assert.doesNotMatch(cartService, /paystackRedirectUrl/);
});
