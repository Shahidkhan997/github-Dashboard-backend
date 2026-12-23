const jwt = require('jsonwebtoken');
const Integration = require('../models/Integration');
const { HttpError, asyncHandler } = require('../lib/httpError');

const SESSION_COOKIE = 'session';
const SESSION_MS = 24 * 60 * 60 * 1000;

// httpOnly keeps the cookie away from page scripts. SameSite=Lax stops other
// websites from sending requests that use it.
const cookieOptions = (config) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.secureCookies,
  path: '/',
});

function startSession(res, integration, config) {
  const token = jwt.sign({}, config.jwtSecret, {
    subject: String(integration._id),
    expiresIn: SESSION_MS / 1000,
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(config), maxAge: SESSION_MS });
}

const endSession = (res, config) => res.clearCookie(SESSION_COOKIE, cookieOptions(config));

// Every private route goes through here. The account always comes from the signed
// cookie, never from an id in the URL or the request body.
const requireSession = (config) =>
  asyncHandler(async (req, res, next) => {
    let payload;
    try {
      payload = jwt.verify(req.cookies[SESSION_COOKIE], config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw new HttpError(401, 'Please sign in');
    }

    req.integration = await Integration.findById(payload.sub);
    if (!req.integration) throw new HttpError(401, 'Please sign in');
    next();
  });

module.exports = { startSession, endSession, requireSession, cookieOptions };
