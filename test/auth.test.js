const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const Integration = require('../src/models/Integration');
const { decrypt } = require('../src/lib/tokenCipher');
const { startTestServer, config } = require('./helpers');

let app;
let nextUser = { id: 1, login: 'first' };
const github = {
  exchangeCode: async (code) => {
    if (code === 'bad') throw new Error('refused');
    return `gh-token-${code}`;
  },
  getUser: async () => nextUser,
};

test.before(async () => { app = await startTestServer(github); });
test.after(() => app?.stop());

const beginSignIn = async (request) => {
  const { location } = await request('/api/auth/github');
  return new URL(location).searchParams.get('state');
};

test('private routes need a session', async () => {
  const request = app.newClient();
  for (const [method, path] of [
    ['GET', '/api/auth/session'], ['GET', '/api/data/collections'], ['GET', '/api/data/summary'],
    ['GET', '/api/data/repositories'], ['GET', '/api/data/repositories/1'],
    ['POST', '/api/github/sync'], ['DELETE', '/api/github/connection'],
  ]) {
    assert.equal((await request(path, { method })).status, 401, `${method} ${path}`);
  }
});

test('GitHub sign-in creates a session and stores the token encrypted', async () => {
  const request = app.newClient();
  const state = await beginSignIn(request);
  const callback = await request(`/api/auth/github/callback?code=abc&state=${state}`);

  // The session is only in the cookie, never in the address.
  assert.equal(callback.location, 'http://frontend.test/dashboard');
  const cookie = callback.headers.getSetCookie().find((c) => c.startsWith('session='));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);

  const session = await request('/api/auth/session');
  assert.equal(session.body.user.login, 'first');
  assert.doesNotMatch(JSON.stringify(session.body), /gh-token|accessToken/);

  const saved = await Integration.findOne({ userId: '1' }).select('+accessToken');
  assert.doesNotMatch(saved.accessToken, /gh-token/);
  assert.equal(decrypt(saved.accessToken, config.encryptionKey), 'gh-token-abc');
  assert.equal((await Integration.findOne({ userId: '1' })).accessToken, undefined);
});

test('the callback refuses a missing, wrong or reused state', async () => {
  const request = app.newClient();
  assert.match((await request('/api/auth/github/callback?code=abc')).location, /error=expired/);

  await beginSignIn(request);
  assert.match((await request('/api/auth/github/callback?code=abc&state=wrong')).location, /error=expired/);

  const state = await beginSignIn(request);
  await request(`/api/auth/github/callback?code=abc&state=${state}`);
  const reused = await request(`/api/auth/github/callback?code=abc&state=${state}`);
  assert.match(reused.location, /error=expired/);
});

test('a cancelled or failed sign-in returns to the sign-in page without a session', async () => {
  const request = app.newClient();
  let state = await beginSignIn(request);
  const cancelled = await request(`/api/auth/github/callback?error=access_denied&state=${state}`);
  assert.match(cancelled.location, /error=cancelled/);

  state = await beginSignIn(request);
  const failed = await request(`/api/auth/github/callback?code=bad&state=${state}`);
  assert.match(failed.location, /error=failed/);
  assert.equal((await request('/api/auth/session')).status, 401);
});

test('refuses forged and expired sessions', async () => {
  const { _id } = await Integration.findOne({ userId: '1' });
  const forged = jwt.sign({}, 'another-secret', { subject: String(_id) });
  const expired = jwt.sign({}, config.jwtSecret, { subject: String(_id), expiresIn: -1 });
  const valid = jwt.sign({}, config.jwtSecret, { subject: String(_id), expiresIn: 60 });
  const statusFor = async (session) => (await app.newClient({ session })('/api/auth/session')).status;
  assert.equal(await statusFor(valid), 200);
  assert.equal(await statusFor(forged), 401);
  assert.equal(await statusFor(expired), 401);
});

test('logging out ends the session', async () => {
  const request = app.newClient();
  await request('/api/auth/demo', { method: 'POST' });
  assert.equal((await request('/api/auth/session')).body.isDemo, true);
  await request('/api/auth/logout', { method: 'POST' });
  assert.equal((await request('/api/auth/session')).status, 401);
});
