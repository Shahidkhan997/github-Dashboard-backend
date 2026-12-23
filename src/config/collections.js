// The one place that says which collections can be read, and which of their fields
// can be shown, sorted, filtered and searched. Anything not listed here is refused.
const Organization = require('../models/Organization');
const Repository = require('../models/Repository');
const Commit = require('../models/Commit');
const PullRequest = require('../models/PullRequest');
const Issue = require('../models/Issue');
const User = require('../models/User');

const text = (field, headerName) => ({ field, headerName, type: 'text' });
const number = (field, headerName) => ({ field, headerName, type: 'number' });
const date = (field, headerName) => ({ field, headerName, type: 'date' });

const collections = {
  organizations: {
    label: 'Organizations',
    model: Organization,
    defaultSort: { login: 1 },
    searchFields: ['login', 'name', 'description'],
    columns: [text('login', 'Login'), text('name', 'Name'), text('description', 'Description')],
  },
  repositories: {
    label: 'Repositories',
    model: Repository,
    defaultSort: { pushed_at: -1 },
    searchFields: ['full_name', 'description', 'language'],
    columns: [
      text('full_name', 'Repository'),
      text('description', 'Description'),
      text('language', 'Language'),
      number('stargazers_count', 'Stars'),
      number('forks_count', 'Forks'),
      number('open_issues_count', 'Open issues'),
      date('created_at', 'Created'),
      date('pushed_at', 'Last push'),
    ],
  },
  commits: {
    label: 'Commits',
    model: Commit,
    byRepository: true,
    defaultSort: { 'author.date': -1 },
    searchFields: ['message', 'author.name', 'sha'],
    columns: [
      text('sha', 'SHA'),
      text('message', 'Message'),
      text('author.name', 'Author'),
      date('author.date', 'Date'),
    ],
  },
  pullrequests: {
    label: 'Pull requests',
    model: PullRequest,
    byRepository: true,
    defaultSort: { created_at: -1 },
    searchFields: ['title', 'user.login', 'state'],
    columns: [
      number('number', 'Number'),
      text('title', 'Title'),
      text('state', 'State'),
      text('user.login', 'Author'),
      date('created_at', 'Created'),
      date('updated_at', 'Updated'),
      date('merged_at', 'Merged'),
    ],
  },
  issues: {
    label: 'Issues',
    model: Issue,
    byRepository: true,
    defaultSort: { created_at: -1 },
    searchFields: ['title', 'user.login', 'state'],
    columns: [
      number('number', 'Number'),
      text('title', 'Title'),
      text('state', 'State'),
      text('user.login', 'Author'),
      number('comments', 'Comments'),
      date('created_at', 'Created'),
      date('updated_at', 'Updated'),
    ],
  },
  users: {
    label: 'Members',
    model: User,
    defaultSort: { login: 1 },
    searchFields: ['login', 'type'],
    columns: [text('login', 'Login'), text('type', 'Type'), text('html_url', 'Profile')],
  },
};

// Object.hasOwn stops names such as "constructor" from matching.
const getCollection = (name) => (Object.hasOwn(collections, name) ? collections[name] : undefined);

module.exports = { collections, getCollection };
