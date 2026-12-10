import assert from 'node:assert/strict';
import process from 'node:process';

function publicOrigin(value, name) {
  assert.ok(value, name + ' is required');
  const url = new globalThis.URL(value);
  assert.equal(value, url.origin, name + ' must contain only the origin');
  assert.equal(url.protocol, 'https:', name + ' must use HTTPS');
  assert.ok(
    url.hostname.includes('.') &&
      !url.hostname.endsWith('.local') &&
      !url.hostname.endsWith('.localhost') &&
      !url.hostname.includes('*') &&
      /[a-z]/u.test(url.hostname.split('.').at(-1)),
    name + ' must use a public DNS name',
  );
  return url.origin;
}

const env = process.env;
const webOnly = process.argv.includes('--web-only');
const project = env.GCP_PROJECT_ID;
assert.match(project ?? '', /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u, 'Set a valid GCP project ID');
assert.notEqual(project, 'bookself-local', 'Production requires a real Firebase project');
assert.equal(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, project, 'Web and API must use the same project');
assert.equal(env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS, 'false', 'Disable Firebase emulators');
assert.ok(env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim(), 'The Firebase public API key is required');
publicOrigin('https://' + (env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? ''), 'Firebase Auth domain');
if (!webOnly || env.NEXT_PUBLIC_API_URL) {
  publicOrigin(env.NEXT_PUBLIC_API_URL, 'Cloud Run API URL');
}

const web = publicOrigin(env.PRODUCTION_WEB_ORIGIN, 'Production Web origin');
if (!webOnly) {
  const allowed = (env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => publicOrigin(origin, 'CORS allowed origin'));
  assert.ok(allowed.includes(web), 'Production Web origin must be present in CORS_ALLOWED_ORIGINS');
}
