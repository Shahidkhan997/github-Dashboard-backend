# GitHub Dashboard: backend

An API that signs people in with GitHub, copies their GitHub data to MongoDB, and serves it to the
[frontend](https://github.com/Shahidkhan997/github-Dashboard-frontend) with paging, sorting,
filtering and search.

**Built with:** Node.js, Express, MongoDB (Mongoose), GitHub OAuth

## Run it

You need Node.js 20 or later and MongoDB.

```bash
npm install
cp .env.example .env    # then fill in JWT_SECRET and TOKEN_ENCRYPTION_KEY
npm run dev
```

`.env.example` explains every setting and has commands that create the two secrets. The API runs on
http://localhost:3000.

**Demo mode:** with `DEMO_MODE=true` you can use the app with made-up data and no GitHub setup.

**GitHub sign-in:** create an OAuth app at https://github.com/settings/developers with the callback
address `http://localhost:3000/api/auth/github/callback`, then add its id and secret to `.env`.

## Test it

```bash
npm test
```

The tests need MongoDB. They use the database `github_dashboard_test` and erase it. Set
`TEST_MONGODB_URI` to use another one; its name must end with `_test`. GitHub is replaced by a fake.

## How it works

1. `GET /api/auth/github` sends the browser to GitHub with a random `state` value.
2. GitHub sends the browser back. The API checks the `state`, gets a token, and starts a session.
3. `POST /api/github/sync` copies organizations, members, repositories, commits, pull requests and
   issues to MongoDB. Running it again updates rows instead of duplicating them.
4. `GET /api/data/:collection` returns one page of rows.

| Folder | What it does |
| --- | --- |
| `src/routes` | The API addresses |
| `src/services` | GitHub requests, syncing, demo data |
| `src/lib/buildQuery.js` | Turns request parameters into a safe MongoDB query |
| `src/config/collections.js` | Lists the tables, and the fields people may sort and filter |
| `src/middleware/session.js` | Creates and checks the session cookie |

### API

All `/api/data` and `/api/github` addresses need a session.

| Request | Purpose |
| --- | --- |
| `GET /api/auth/options` | Which sign-in methods are on |
| `GET /api/auth/session` | Who is signed in |
| `POST /api/auth/demo`, `POST /api/auth/logout` | Start the demo, sign out |
| `POST /api/github/sync` | Sync from GitHub |
| `DELETE /api/github/connection` | Delete the saved token and all synced data |
| `GET /api/data/collections`, `GET /api/data/summary` | Tables with their columns, and row counts |
| `GET /api/data/repositories/:id` | One repository |
| `GET /api/data/:collection` | Rows: `page`, `limit` (up to 100), `sortField`, `sortOrder`, `search`, `filters`, `repositoryId` |

### Security choices

- The account comes from a signed cookie, never from an id in the request, so nobody can ask for
  another person's data.
- The cookie is `HttpOnly` and `SameSite=Lax`. The token is not in the address or in browser storage.
- GitHub tokens are encrypted with AES-256-GCM before they are saved.
- Search text is escaped, and only listed fields can be sorted or filtered.
- The default GitHub permissions do not include private repositories.

## Known limits

- One sync reads up to 100 repositories, with the newest 300 commits, pull requests and issues of each.
- A sync runs inside one request. A job queue would suit large accounts better.
- Things deleted on GitHub stay in the database until the account is disconnected.
- Date filters use UTC days.
