const express = require('express');
const Repository = require('../models/Repository');
const { collections, getCollection } = require('../config/collections');
const { buildQuery } = require('../lib/buildQuery');
const { HttpError, asyncHandler } = require('../lib/httpError');

const router = express.Router();

// Every query below is limited to req.integration, set by the session middleware.

router.get('/collections', (req, res) => {
  res.json(
    Object.entries(collections).map(([name, { label, columns }]) => ({ name, label, columns }))
  );
});

router.get('/summary', asyncHandler(async (req, res) => {
  const counts = await Promise.all(
    Object.entries(collections).map(async ([name, { model }]) => [
      name,
      await model.countDocuments({ integrationId: req.integration._id }),
    ])
  );
  res.json(Object.fromEntries(counts));
}));

router.get('/repositories/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const repository =
    Number.isSafeInteger(id) &&
    (await Repository.findOne({ integrationId: req.integration._id, id })
      .select('-_id -__v -integrationId')
      .lean());
  if (!repository) throw new HttpError(404, 'Repository not found');
  res.json(repository);
}));

router.get('/:collection', asyncHandler(async (req, res) => {
  const collection = getCollection(req.params.collection);
  if (!collection) throw new HttpError(404, 'Unknown collection');

  const { where, sort, skip, limit, page } = buildQuery(req.query, collection, req.integration._id);
  // Only the listed columns are sent, plus the id used for links.
  const fields = ['id', ...collection.columns.map((column) => column.field)].join(' ');

  const [data, total] = await Promise.all([
    collection.model.find(where).select(fields).sort(sort).skip(skip).limit(limit).lean(),
    collection.model.countDocuments(where),
  ]);
  res.json({ data, total, page, limit });
}));

module.exports = router;
