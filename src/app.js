const express = require('express');
const cookieParser = require('cookie-parser');
const { HttpError } = require('./lib/httpError');
const { requireSession } = require('./middleware/session');
const { createAuthRouter } = require('./routes/auth');
const { createGithubRouter } = require('./routes/github');
const dataRouter = require('./routes/data');

// Builds the app without opening a port, so tests can start their own copy.
function createApp({ config, github }) {
  const app = express();
  app.disable('x-powered-by');
  // Keeps query values as plain text: "?search[$ne]=x" does not become an object.
  app.set('query parser', 'simple');
  app.use(cookieParser());

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', createAuthRouter({ config, github }));
  app.use('/api/github', requireSession(config), createGithubRouter({ config, github }));
  app.use('/api/data', requireSession(config), dataRouter);
  app.use('/api', (req, res, next) => next(new HttpError(404, 'Not found')));

  app.use((error, req, res, next) => {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error(`${req.method} ${req.path} failed:`, error.message);
    return res.status(500).json({ message: 'Something went wrong' });
  });

  return app;
}

module.exports = { createApp };
