const test = require('node:test');
const assert = require('node:assert/strict');
const Commit = require('../src/models/Commit');
const Integration = require('../src/models/Integration');
const Repository = require('../src/models/Repository');
const { createApp } = require('../src/app');
const { startTestServer, config } = require('./helpers');

let app;
let demo;
let owner;

const repo = {
  id: 501, name: 'private-app', full_name: 'owner/private-app', pushed_at: '2026-06-01T00:00:00Z',
};
const failure = (status, headers = {}) => Object.assign(new Error('x'), { response: { status, headers } });
const responses = {
  '/user/repos': [repo],
  '/user/orgs': [{ id: 9, login: 'org' }],
  '/orgs/org/repos': failure(403),
  '/orgs/org/members': [{ id: 3, login: 'member', type: 'User' }],
  '/repos/owner/private-app/commits': [
    { sha: 'a1', html_url: 'u', commit: { message: 'First', author: { name: 'Owner', date: '2026-05-01T10:00:00Z' } } },
  ],
  '/repos/owner/private-app/pulls': [{ id: 71, number: 1, title: 'Add page', state: 'open' }],
  '/repos/owner/private-app/issues': [
    { id: 81, number: 2, title: 'Broken page', state: 'open' },
    { id: 71, number: 1, title: 'Add page', state: 'open', pull_request: {} },
  ],
};
const tokensUsed = new Set();
const github = {
  exchangeCode: async () => 'owner-token',
  getUser: async () => ({ id: 42, login: 'owner' }),
  list: async (path, token) => {
    tokensUsed.add(token);
    if (responses[path] instanceof Error) throw responses[path];
    return responses[path];
  },
};

test.before(async () => {
  app = await startTestServer(github);
  demo = app.newClient();
  await demo('/api/auth/demo', { method: 'POST' });
  owner = app.newClient();
  const { location } = await owner('/api/auth/github');
  const state = new URL(location).searchParams.get('state');
  await owner(`/api/auth/github/callback?code=ok&state=${state}`);
});
test.after(() => app?.stop());

const url = (collection, params) => `/api/data/${collection}?${new URLSearchParams(params)}`;

test('sync saves GitHub data, skips pull requests listed as issues, and reports failures', async () => {
  const { status, body } = await owner('/api/github/sync', { method: 'POST' });
  assert.equal(status, 200);
  assert.deepEqual(body.counts, {
    organizations: 1, repositories: 1, commits: 1, pullrequests: 1, issues: 1, users: 1,
  });
  assert.deepEqual(body.errors, ['org repositories: GitHub answered 403']);
  assert.deepEqual([...tokensUsed], ['owner-token']);
});

test('syncing twice does not duplicate rows', async () => {
  await owner('/api/github/sync', { method: 'POST' });
  const { body } = await owner('/api/data/summary');
  assert.equal(body.commits, 1);
  assert.equal(body.repositories, 1);
});

test('sync stops with a clear message when the GitHub allowance is used up', async () => {
  const original = responses['/user/repos'];
  responses['/user/repos'] = failure(403, { 'x-ratelimit-remaining': '0' });
  const { status, body } = await owner('/api/github/sync', { method: 'POST' });
  responses['/user/repos'] = original;
  assert.equal(status, 503);
  assert.match(body.message, /request limit/);
});

test('an account only sees its own rows', async () => {
  const mine = await owner(url('repositories', {}));
  assert.deepEqual(mine.body.data.map((r) => r.full_name), ['owner/private-app']);

  assert.equal((await demo(url('repositories', { search: 'private-app' }))).body.total, 0);
  assert.equal((await demo('/api/data/repositories/501')).status, 404);
  assert.equal((await demo(url('commits', { repositoryId: 501 }))).body.total, 0);
  assert.equal((await owner('/api/data/repositories/501')).body.name, 'private-app');
});

test('pages, sorts, searches and filters on the server', async () => {
  const first = await demo(url('commits', { page: 1, limit: 100 }));
  const last = await demo(url('commits', { page: 4, limit: 100 }));
  assert.equal(first.body.total, 320);
  assert.equal(first.body.data.length, 100);
  assert.equal(last.body.data.length, 20);

  const sorted = await demo(url('repositories', { sortField: 'stargazers_count', sortOrder: 'desc' }));
  const stars = sorted.body.data.map((r) => r.stargazers_count);
  assert.deepEqual(stars, [...stars].sort((a, b) => b - a));

  const filters = JSON.stringify({ language: { type: 'equals', filter: 'typescript' } });
  assert.equal((await demo(url('repositories', { filters }))).body.total, 2);
  assert.equal((await demo(url('repositories', { search: '.*' }))).body.total, 0);
});

test('bad input gets a 400 or 404 answer, not a server error', async () => {
  assert.equal((await demo(url('commits', { sortField: '$where' }))).status, 400);
  assert.equal((await demo('/api/data/commits?limit=-1')).status, 400);
  assert.equal((await demo('/api/data/constructor')).status, 404);
  assert.equal((await demo('/api/data/repositories/abc')).status, 404);
  assert.equal((await demo('/api/data/commits?search[$ne]=x')).status, 200);
});

test('the shared demo account cannot sync or be deleted', async () => {
  assert.equal((await demo('/api/github/sync', { method: 'POST' })).status, 403);
  assert.equal((await demo('/api/github/connection', { method: 'DELETE' })).status, 403);
});

test('disconnecting deletes the account data and leaves other accounts alone', async () => {
  const { _id } = await Integration.findOne({ userId: '42' });
  assert.equal((await owner('/api/github/connection', { method: 'DELETE' })).status, 204);
  assert.equal(await Integration.countDocuments({ _id }), 0);
  assert.equal(await Repository.countDocuments({ integrationId: _id }), 0);
  assert.equal(await Commit.countDocuments({ integrationId: _id }), 0);
  assert.equal((await owner('/api/auth/session')).status, 401);
  assert.equal((await demo('/api/data/summary')).body.commits, 320);
});

test('demo sign-in is refused when demo mode is off', async () => {
  const server = createApp({ config: { ...config, demoMode: false }, github }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/demo`, { method: 'POST' });
  await new Promise((resolve) => server.close(resolve));
  assert.equal(res.status, 404);
});
