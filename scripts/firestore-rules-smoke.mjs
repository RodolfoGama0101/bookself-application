import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const project = 'bookself-local';
const auth = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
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
const base = 'http://127.0.0.1:8081/v1/projects/' + project + '/databases/(default)/documents';
const path = base + '/users/' + localId + '/mediaItems/rules-smoke';
const headers = { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' };

const read = await globalThis.fetch(path, { headers });
assert.equal(read.status, 403, 'Firestore must deny direct reads from authenticated SDK clients');
const write = await globalThis.fetch(path, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ fields: { title: { stringValue: 'Synthetic rules test' } } }),
});
assert.equal(write.status, 403, 'Firestore must deny direct writes from authenticated SDK clients');
