const crypto = require('crypto');
const express = require('express');
const Integration = require('../models/Integration');
const { encrypt } = require('../lib/tokenCipher');
const { HttpError, asyncHandler } = require('../lib/httpError');
const { startSession, endSession, requireSession, cookieOptions } = require('../middleware/session');
const { getDemoIntegration } = require('../services/demoData');

const STATE_COOKIE = 'oauth_state';
const STATE_MS = 10 * 60 * 1000;

function isSameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function createAuthRouter({ config, github }) {
  const router = express.Router();
  const githubEnabled = Boolean(config.github.clientId && config.github.clientSecret);
  const failedSignIn = (reason) => `${config.frontendUrl}/auth/signin?error=${reason}`;

  // Tells the sign-in page which buttons to show.
  router.get('/options', (req, res) => {
    res.json({ github: githubEnabled, demo: config.demoMode });
  });

  // Step 1: send the browser to GitHub with a random "state" value.
  router.get('/github', (req, res) => {
    if (!githubEnabled) return res.redirect(failedSignIn('not_configured'));

    const state = crypto.randomBytes(32).toString('hex');
    res.cookie(STATE_COOKIE, state, { ...cookieOptions(config), maxAge: STATE_MS });

    const url = new URL('https://github.com/login/oauth/authorize');
    url.search = new URLSearchParams({
      client_id: config.github.clientId,
      redirect_uri: config.github.redirectUrl,
      scope: config.github.scopes,
      state,
    });
    return res.redirect(url.toString());
  });

  // Step 2: GitHub sends the browser back. The state must match the cookie, which
  // proves that this browser started the sign-in.
  router.get('/github/callback', async (req, res) => {
    const { code, state } = req.query;
    const expectedState = req.cookies[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, cookieOptions(config));

    if (!isSameText(state, expectedState)) return res.redirect(failedSignIn('expired'));
    if (typeof code !== 'string') return res.redirect(failedSignIn('cancelled'));

    try {
      const token = await github.exchangeCode(code);
      const user = await github.getUser(token);
      const integration = await Integration.findOneAndUpdate(
        { userId: String(user.id), provider: 'github' },
        {
          $set: {
            accessToken: encrypt(token, config.encryptionKey),
            connectedAt: new Date(),
            userInfo: {
              login: user.login,
              name: user.name,
              email: user.email,
              avatar_url: user.avatar_url,
              company: user.company,
              location: user.location,
            },
          },
        },
        { upsert: true, returnDocument: 'after' }
      );
      startSession(res, integration, config);
      return res.redirect(`${config.frontendUrl}/dashboard`);
    } catch (error) {
      // Only the message: the full error object can contain the client secret.
      console.error('GitHub sign-in failed:', error.message);
      return res.redirect(failedSignIn('failed'));
    }
  });

  router.post('/demo', asyncHandler(async (req, res) => {
    if (!config.demoMode) throw new HttpError(404, 'Demo mode is off');
    startSession(res, await getDemoIntegration(), config);
    res.status(204).end();
  }));

  router.get('/session', requireSession(config), (req, res) => {
    const { userInfo, isDemo, connectedAt, lastSyncAt } = req.integration;
    res.json({ user: userInfo, isDemo, connectedAt, lastSyncAt: lastSyncAt ?? null });
  });

  router.post('/logout', (req, res) => {
    endSession(res, config);
    res.status(204).end();
  });

  return router;
}

module.exports = { createAuthRouter };
