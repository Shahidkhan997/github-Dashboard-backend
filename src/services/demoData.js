const crypto = require('crypto');
const Integration = require('../models/Integration');
const Organization = require('../models/Organization');
const Repository = require('../models/Repository');
const Commit = require('../models/Commit');
const PullRequest = require('../models/PullRequest');
const Issue = require('../models/Issue');
const User = require('../models/User');

// Made-up data for demo mode. It is the same every time and covers several pages.
const PEOPLE = ['demo-user', 'amina-dev', 'lucas-dev', 'mei-dev', 'omar-dev'];
const PROJECTS = [
  ['web-app', 'TypeScript', 'Customer web app'],
  ['api', 'JavaScript', 'REST API'],
  ['design-system', 'TypeScript', 'Shared interface components'],
  ['mobile', 'Dart', 'Mobile app'],
  ['reports', 'Python', 'Scheduled reports'],
  ['infra', 'Shell', 'Deployment scripts'],
  ['docs', 'Markdown', 'Team documentation'],
  ['search', 'Go', 'Search service'],
];
const AREAS = ['login page', 'data table', 'date filter', 'export', 'search box', 'user menu', 'settings page'];
const ACTIONS = ['Fix', 'Add', 'Update', 'Test', 'Simplify'];

const DAY_MS = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 5, 9);
const day = (n) => new Date(START + n * DAY_MS);
const pick = (list, n) => list[n % list.length];
const title = (n) => `${pick(ACTIONS, n)} ${pick(AREAS, n * 3 + 1)}`;
const person = (n) => ({ id: (n % PEOPLE.length) + 1, login: pick(PEOPLE, n) });

function buildDemoRows(integrationId) {
  const rows = { organizations: [], repositories: [], commits: [], pulls: [], issues: [], users: [] };

  rows.organizations.push({
    integrationId, id: 1, login: 'demo-team', name: 'Demo Team', description: 'Sample organization',
  });
  PEOPLE.forEach((login, i) => rows.users.push({ integrationId, id: i + 1, login, type: 'User' }));

  PROJECTS.forEach(([name, language, description], r) => {
    const repositoryId = r + 1;
    const base = { integrationId, repositoryId };

    for (let i = 0; i < 40; i++) {
      const author = { name: pick(PEOPLE, i + r), date: day(i * 6 + r) };
      const sha = crypto.createHash('sha1').update(`${name}-${i}`).digest('hex');
      rows.commits.push({ ...base, sha, message: title(i + r), author, committer: author });
    }
    for (let i = 0; i < 15; i++) {
      const open = i > 11;
      const created = day(i * 15 + r);
      rows.pulls.push({
        ...base, id: repositoryId * 1000 + i, number: i * 2 + 1, title: title(i + r),
        state: open ? 'open' : 'closed', user: person(i + r), created_at: created,
        updated_at: new Date(created.getTime() + 2 * DAY_MS),
        merged_at: open ? null : new Date(created.getTime() + 2 * DAY_MS),
      });
      rows.issues.push({
        ...base, id: repositoryId * 1000 + i, number: i * 2 + 2,
        title: `Problem with the ${pick(AREAS, i + r)}`, state: i % 3 ? 'closed' : 'open',
        user: person(i + r + 2), comments: (i * 7 + r) % 9, created_at: created,
        updated_at: new Date(created.getTime() + 4 * DAY_MS),
      });
    }

    rows.repositories.push({
      integrationId, id: repositoryId, organizationId: 1, name, full_name: `demo-team/${name}`,
      description, language, private: false, default_branch: 'main',
      stargazers_count: (r * 37 + 12) % 90, forks_count: (r * 11 + 3) % 20, open_issues_count: 5,
      created_at: day(r), updated_at: day(234 + r), pushed_at: day(234 + r),
    });
  });
  return rows;
}

/** Returns the shared demo account, adding its sample data the first time. */
async function getDemoIntegration() {
  const integration = await Integration.findOneAndUpdate(
    { userId: 'demo', provider: 'github' },
    {
      $set: {
        isDemo: true,
        userInfo: { login: 'demo-user', name: 'Demo User', company: 'Demo Team' },
      },
    },
    { upsert: true, returnDocument: 'after' }
  );
  if (integration.lastSyncAt) return integration;

  const rows = buildDemoRows(integration._id);
  const save = (Model, list, keys) =>
    Model.bulkWrite(
      list.map((row) => ({
        updateOne: {
          filter: Object.fromEntries(['integrationId', ...keys].map((key) => [key, row[key]])),
          update: { $set: row },
          upsert: true,
        },
      })),
      { ordered: false }
    );
  await Promise.all([
    save(Organization, rows.organizations, ['id']),
    save(User, rows.users, ['id']),
    save(Repository, rows.repositories, ['id']),
    save(Commit, rows.commits, ['repositoryId', 'sha']),
    save(PullRequest, rows.pulls, ['repositoryId', 'id']),
    save(Issue, rows.issues, ['repositoryId', 'id']),
  ]);

  // Saved last, so an interrupted setup is repeated next time.
  integration.lastSyncAt = new Date();
  await integration.save();
  return integration;
}

module.exports = { getDemoIntegration };
