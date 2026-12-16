import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const project = 'bookself-local';
const auth = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';

async function signUpSyntheticReader() {
  const session = await globalThis.fetch(auth + '/accounts:signUp?key=demo-api-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'rules-' + randomUUID() + '@example.test',
      password: 'SyntheticRulesTest-13!',
      returnSecureToken: true,
    }),
  });

  assert.equal(session.status, 200, 'The Auth emulator must issue a client ID token');
  const { localId, idToken } = await session.json();
  assert.ok(localId && idToken, 'The synthetic client session must be authenticated');
  return { localId, idToken };
}

async function assertDeniedReadAndWrite(path, headers, payload, label) {
  const read = await globalThis.fetch(path, { headers });
  assert.equal(read.status, 403, `Firestore must deny direct reads (${label})`);
  const write = await globalThis.fetch(path, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  assert.equal(write.status, 403, `Firestore must deny direct writes (${label})`);
}

const { localId, idToken } = await signUpSyntheticReader();
const otherUid = 'other-synthetic-' + randomUUID();
const base = 'http://127.0.0.1:8081/v1/projects/' + project + '/databases/(default)/documents';

const unauthHeaders = { 'Content-Type': 'application/json' };
const authHeaders = { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' };

const ownMediaPath = base + '/users/' + localId + '/mediaItems/rules-smoke';
const sharedPath = base + '/sharedCollections/rules-smoke';
const otherSummaryPath = base + '/users/' + otherUid + '/stats/summary';
const otherBiblePlanPath = base + '/users/' + otherUid + '/biblePlans/rules-smoke';

await assertDeniedReadAndWrite(
  ownMediaPath,
  authHeaders,
  { fields: { title: { stringValue: 'Synthetic rules test' } } },
  'authenticated own mediaItems',
);

await assertDeniedReadAndWrite(
  ownMediaPath,
  unauthHeaders,
  { fields: { title: { stringValue: 'Synthetic unauth rules test' } } },
  'unauthenticated mediaItems',
);

await assertDeniedReadAndWrite(
  sharedPath,
  unauthHeaders,
  { fields: { name: { stringValue: 'Synthetic shared collection' } } },
  'unauthenticated sharedCollections',
);

await assertDeniedReadAndWrite(
  sharedPath,
  authHeaders,
  { fields: { name: { stringValue: 'Synthetic shared collection' } } },
  'authenticated sharedCollections',
);

await assertDeniedReadAndWrite(
  otherSummaryPath,
  authHeaders,
  { fields: { updatedAt: { stringValue: '2026-12-16T00:00:00Z' } } },
  'cross-user stats/summary',
);

await assertDeniedReadAndWrite(
  otherBiblePlanPath,
  authHeaders,
  { fields: { name: { stringValue: 'Synthetic cross-user plan' } } },
  'cross-user biblePlans',
);
