const Organization = require('../models/Organization');
const Repository = require('../models/Repository');
const Commit = require('../models/Commit');
const PullRequest = require('../models/PullRequest');
const Issue = require('../models/Issue');
const User = require('../models/User');
const { HttpError } = require('../lib/httpError');

// Limits keep one sync well inside GitHub's allowance of 5,000 requests an hour.
const MAX_REPOSITORIES = 100;
const PAGES = { organizations: 1, members: 2, repositories: 2, perRepository: 3 };

const REPOSITORIES_AT_ONCE = 4;

const DATA_MODELS = [Organization, Repository, Commit, PullRequest, Issue, User];

const running = new Set();

// Adds new rows and updates existing ones, so a sync can be repeated safely.
async function saveAll(Model, integrationId, rows, keys) {
  if (!rows.length) return 0;
  await Model.bulkWrite(
    rows.map((row) => ({
      updateOne: {
        filter: { integrationId, ...Object.fromEntries(keys.map((key) => [key, row[key]])) },
        update: { $set: row },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  return rows.length;
}

async function syncAccount(integration, token, github) {
  const id = integration._id;
  const counts = { organizations: 0, repositories: 0, commits: 0, pullrequests: 0, issues: 0, users: 0 };
  const errors = [];

  // One failure, such as an organization that blocks the app, must not stop the rest.
  const attempt = async (label, work) => {
    try {
      return await work();
    } catch (error) {
      const status = error.response?.status;
      // A rejected token or a used-up allowance would fail every later call too.
      if (status === 401) throw new HttpError(502, 'GitHub rejected the saved access. Please sign in again.');
      if (status === 429 || error.response?.headers?.['x-ratelimit-remaining'] === '0') {
        throw new HttpError(503, "GitHub's request limit is used up. Please try again later.");
      }
      if (status === 409) return undefined; // GitHub's answer for an empty repository
      errors.push(`${label}: ${status ? `GitHub answered ${status}` : 'could not be synced'}`);
      return undefined;
    }
  };

  const repositories = new Map();
  const addRepositories = (list) => list.forEach((repo) => repositories.set(repo.id, repo));

  await attempt('Your repositories', async () =>
    addRepositories(
      await github.list('/user/repos', token, {
        maxPages: PAGES.repositories,
        params: { affiliation: 'owner', sort: 'pushed' },
      })
    )
  );

  const organizations =
    (await attempt('Organizations', () =>
      github.list('/user/orgs', token, { maxPages: PAGES.organizations })
    )) ?? [];
  counts.organizations = await saveAll(
    Organization,
    id,
    organizations.map((org) => ({ ...org, name: org.name || org.login })),
    ['id']
  );

  for (const org of organizations) {
    await attempt(`${org.login} repositories`, async () =>
      addRepositories(
        await github.list(`/orgs/${org.login}/repos`, token, {
          maxPages: PAGES.repositories,
          params: { sort: 'pushed' },
        })
      )
    );
    await attempt(`${org.login} members`, async () => {
      const members = await github.list(`/orgs/${org.login}/members`, token, { maxPages: PAGES.members });
      counts.users += await saveAll(User, id, members, ['id']);
    });
  }

  const selected = [...repositories.values()]
    .sort((a, b) => String(b.pushed_at).localeCompare(String(a.pushed_at)))
    .slice(0, MAX_REPOSITORIES);
  counts.repositories = await saveAll(Repository, id, selected, ['id']);

  const syncRepository = (repo) => {
    const path = `/repos/${repo.full_name}`;
    const options = { maxPages: PAGES.perRepository };
    const forRepo = (item) => ({ ...item, repositoryId: repo.id });

    return Promise.all([
      attempt(`${repo.full_name} commits`, async () => {
        const commits = await github.list(`${path}/commits`, token, options);
        const rows = commits.map((item) => ({
          repositoryId: repo.id,
          sha: item.sha,
          message: item.commit.message,
          author: item.commit.author,
          committer: item.commit.committer,
          html_url: item.html_url,
        }));
        counts.commits += await saveAll(Commit, id, rows, ['repositoryId', 'sha']);
      }),
      attempt(`${repo.full_name} pull requests`, async () => {
        const pulls = await github.list(`${path}/pulls`, token, { ...options, params: { state: 'all' } });
        counts.pullrequests += await saveAll(PullRequest, id, pulls.map(forRepo), ['repositoryId', 'id']);
      }),
      attempt(`${repo.full_name} issues`, async () => {
        const issues = await github.list(`${path}/issues`, token, { ...options, params: { state: 'all' } });
        // GitHub also lists pull requests as issues.
        const rows = issues.filter((issue) => !issue.pull_request).map(forRepo);
        counts.issues += await saveAll(Issue, id, rows, ['repositoryId', 'id']);
      }),
    ]);
  };
  for (let i = 0; i < selected.length; i += REPOSITORIES_AT_ONCE) {
    await Promise.all(selected.slice(i, i + REPOSITORIES_AT_ONCE).map(syncRepository));
  }

  integration.lastSyncAt = new Date();
  await integration.save();
  return { counts, errors, syncedAt: integration.lastSyncAt };
}

/** Copies the account's GitHub data to the database. Only one sync per account at a time. */
async function sync(integration, token, github) {
  const key = String(integration._id);
  if (running.has(key)) throw new HttpError(409, 'A sync is already running');
  running.add(key);
  try {
    return await syncAccount(integration, token, github);
  } finally {
    running.delete(key);
  }
}

async function deleteAccount(integration) {
  if (running.has(String(integration._id))) {
    throw new HttpError(409, 'Please wait for the sync to finish');
  }
  await Promise.all(DATA_MODELS.map((Model) => Model.deleteMany({ integrationId: integration._id })));
  await integration.deleteOne();
}

module.exports = { sync, deleteAccount };
