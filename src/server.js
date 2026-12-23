require('dotenv').config();
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { loadConfig } = require('./config');
const { createGithubClient } = require('./services/githubClient');

async function start() {
  const config = loadConfig();
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });

  const app = createApp({ config, github: createGithubClient(config.github) });
  app.listen(config.port, () => console.log(`API running on http://localhost:${config.port}`));
}

start().catch((error) => {
  console.error('Could not start:', error.message);
  process.exit(1);
});
