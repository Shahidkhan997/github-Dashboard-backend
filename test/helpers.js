const crypto = require('crypto');
const mongoose = require('mongoose');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');

const MONGO_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/github_dashboard_test';

const config = loadConfig({
  JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'),
  GITHUB_CLIENT_ID: 'test-client',
  GITHUB_CLIENT_SECRET: 'test-client-secret',
  FRONTEND_URL: 'http://frontend.test',
  DEMO_MODE: 'true',
});

async function startTestServer(github = {}) {
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  // The tests erase the database, so refuse to run on anything but a test one.
  if (!mongoose.connection.name.endsWith('_test')) {
    throw new Error('The test database name must end with "_test"');
  }
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));

  const app = createApp({ config, github });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    // Returns a small browser stand-in that remembers its own cookies.
    newClient(cookies = {}) {
      const jar = new Map(Object.entries(cookies));
      return async function request(path, options = {}) {
        const res = await fetch(baseUrl + path, {
          redirect: 'manual',
          ...options,
          headers: { ...options.headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
        });
        for (const header of res.headers.getSetCookie()) {
          const [, name, value] = header.match(/^([^=]+)=([^;]*)/);
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
        const body = await res.text();
        return {
          status: res.status,
          headers: res.headers,
          location: res.headers.get('location'),
          body: body && res.headers.get('content-type')?.includes('json') ? JSON.parse(body) : body,
        };
      };
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    },
  };
}

module.exports = { startTestServer, config };
