const test = require('node:test');
const assert = require('node:assert/strict');
const { buildQuery, MAX_LIMIT } = require('../src/lib/buildQuery');
const { getCollection } = require('../src/config/collections');

const repositories = getCollection('repositories');
const build = (params, collection = repositories) => buildQuery(params, collection, 'account-1');
const filter = (filters) => build({ filters: JSON.stringify(filters) }).where.$and[1];
const refuses = (params, message) =>
  assert.throws(() => build(params), (error) => error.status === 400 && message.test(error.message));

test('always limits the query to the signed-in account', () => {
  assert.deepEqual(build({}).where, { $and: [{ integrationId: 'account-1' }] });
});

test('works out paging and caps the page size', () => {
  assert.equal(build({ page: '3', limit: '20' }).skip, 40);
  assert.equal(build({ limit: '999999' }).limit, MAX_LIMIT);
  refuses({ page: '0' }, /page/);
  refuses({ limit: 'abc' }, /limit/);
});

test('treats search text as plain text, not as a pattern', () => {
  const { $or } = build({ search: '(a+)+$' }).where.$and[1];
  assert.equal($or[0].full_name.$regex, '\\(a\\+\\)\\+\\$');
  refuses({ search: 'x'.repeat(201) }, /search/);
});

test('sorts by known columns only', () => {
  assert.deepEqual(build({ sortField: 'forks_count', sortOrder: 'asc' }).sort, { forks_count: 1, _id: 1 });
  refuses({ sortField: 'integrationId' }, /Cannot sort/);
});

test('builds number and date filters', () => {
  assert.deepEqual(filter({ stargazers_count: { type: 'inRange', filter: 5, filterTo: 10 } }), {
    stargazers_count: { $gte: 5, $lte: 10 },
  });
  assert.deepEqual(filter({ created_at: { type: 'equals', dateFrom: '2026-05-01 00:00:00' } }), {
    created_at: { $gte: new Date('2026-05-01T00:00:00Z'), $lt: new Date('2026-05-02T00:00:00Z') },
  });
});

test('refuses unknown fields, unknown filter types and wrong values', () => {
  refuses({ filters: '{bad' }, /JSON/);
  refuses({ filters: '{"$where":{"type":"equals","filter":"1"}}' }, /Cannot filter/);
  refuses({ filters: '{"language":{"type":"constructor","filter":"a"}}' }, /Unsupported/);
  refuses({ filters: '{"language":{"type":"contains","filter":{"$ne":null}}}' }, /must be text/);
  refuses({ filters: '{"stargazers_count":{"type":"equals","filter":"5"}}' }, /number/);
  refuses({ filters: '{"created_at":{"type":"equals","dateFrom":"soon"}}' }, /date/);
});

test('limits only suitable collections to one repository', () => {
  assert.deepEqual(build({ repositoryId: '7' }, getCollection('commits')).where.$and[1], { repositoryId: 7 });
  refuses({ repositoryId: '7' }, /cannot be limited/);
});

test('does not find collections through built-in object names', () => {
  assert.equal(getCollection('constructor'), undefined);
});
