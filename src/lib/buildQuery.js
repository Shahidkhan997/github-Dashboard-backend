const { HttpError } = require('./httpError');

const MAX_LIMIT = 100;
const MAX_TEXT_LENGTH = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

// People type plain text, not patterns. Escaping also prevents slow, hostile patterns.
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readText(value, name) {
  if (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH) {
    throw new HttpError(400, `${name} must be text of up to ${MAX_TEXT_LENGTH} characters`);
  }
  return value;
}

function readWholeNumber(value, fallback, name) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new HttpError(400, `${name} must be a whole number above 0`);
  }
  return number;
}

function readNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new HttpError(400, 'Number filters need a number');
  }
  return value;
}

// AG Grid sends "2024-05-01 00:00:00". Filters work on whole days in UTC.
function readDay(value) {
  const day = new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime())) throw new HttpError(400, 'Date filters need a valid date');
  return day;
}

const nextDay = (day) => new Date(day.getTime() + DAY_MS);

const filterBuilders = {
  text: {
    contains: (f) => ({ $regex: escapeRegex(readText(f.filter, 'filter')), $options: 'i' }),
    startsWith: (f) => ({ $regex: `^${escapeRegex(readText(f.filter, 'filter'))}`, $options: 'i' }),
    equals: (f) => ({ $regex: `^${escapeRegex(readText(f.filter, 'filter'))}$`, $options: 'i' }),
  },
  number: {
    equals: (f) => ({ $eq: readNumber(f.filter) }),
    greaterThan: (f) => ({ $gt: readNumber(f.filter) }),
    lessThan: (f) => ({ $lt: readNumber(f.filter) }),
    inRange: (f) => ({ $gte: readNumber(f.filter), $lte: readNumber(f.filterTo) }),
  },
  date: {
    equals: (f) => ({ $gte: readDay(f.dateFrom), $lt: nextDay(readDay(f.dateFrom)) }),
    greaterThan: (f) => ({ $gte: nextDay(readDay(f.dateFrom)) }),
    lessThan: (f) => ({ $lt: readDay(f.dateFrom) }),
    inRange: (f) => ({ $gte: readDay(f.dateFrom), $lt: nextDay(readDay(f.dateTo)) }),
  },
};

function buildFilters(rawFilters, columns) {
  if (!rawFilters) return [];

  let filters;
  try {
    filters = JSON.parse(rawFilters);
  } catch {
    throw new HttpError(400, 'filters must be valid JSON');
  }
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
    throw new HttpError(400, 'filters must be an object');
  }

  return Object.entries(filters).map(([field, filter]) => {
    const column = columns.find((c) => c.field === field);
    if (!column) throw new HttpError(400, `Cannot filter by "${field}"`);

    const builders = filterBuilders[column.type];
    if (!filter || !Object.hasOwn(builders, filter.type)) {
      throw new HttpError(400, `Unsupported filter for "${field}"`);
    }
    return { [field]: builders[filter.type](filter) };
  });
}

function buildSearch(search, searchFields) {
  if (!search) return [];
  const pattern = { $regex: escapeRegex(readText(search, 'search')), $options: 'i' };
  return [{ $or: searchFields.map((field) => ({ [field]: pattern })) }];
}

function buildSort({ sortField, sortOrder }, collection) {
  if (!sortField) return { ...collection.defaultSort, _id: 1 };
  if (!collection.columns.some((column) => column.field === sortField)) {
    throw new HttpError(400, `Cannot sort by "${sortField}"`);
  }
  // _id breaks ties, so a row cannot appear on two pages.
  return { [sortField]: sortOrder === 'asc' ? 1 : -1, _id: 1 };
}

/** Turns request parameters into a MongoDB query that only reads one account's rows. */
function buildQuery(params, collection, integrationId) {
  const page = readWholeNumber(params.page, 1, 'page');
  const limit = Math.min(readWholeNumber(params.limit, 25, 'limit'), MAX_LIMIT);

  const conditions = [
    { integrationId },
    ...buildFilters(params.filters, collection.columns),
    ...buildSearch(params.search, collection.searchFields),
  ];
  if (params.repositoryId !== undefined) {
    if (!collection.byRepository) {
      throw new HttpError(400, 'This collection cannot be limited to one repository');
    }
    conditions.push({ repositoryId: readWholeNumber(params.repositoryId, undefined, 'repositoryId') });
  }

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    where: { $and: conditions },
    sort: buildSort(params, collection),
  };
}

module.exports = { buildQuery, MAX_LIMIT };
