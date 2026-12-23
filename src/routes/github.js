const express = require('express');
const Integration = require('../models/Integration');
const { decrypt } = require('../lib/tokenCipher');
const { HttpError, asyncHandler } = require('../lib/httpError');
const { endSession } = require('../middleware/session');
const { sync, deleteAccount } = require('../services/syncService');

function createGithubRouter({ config, github }) {
  const router = express.Router();

  // The demo account is shared by everyone who tries the app.
  router.use((req, res, next) => {
    next(req.integration.isDemo ? new HttpError(403, 'Not available in the demo') : undefined);
  });

  router.post('/sync', asyncHandler(async (req, res) => {
    const { accessToken } = await Integration.findById(req.integration._id).select('+accessToken');
    const token = decrypt(accessToken, config.encryptionKey);
    res.json(await sync(req.integration, token, github));
  }));

  // Deletes the saved token and all synced data.
  router.delete('/connection', asyncHandler(async (req, res) => {
    await deleteAccount(req.integration);
    endSession(res, config);
    res.status(204).end();
  }));

  return router;
}

module.exports = { createGithubRouter };
