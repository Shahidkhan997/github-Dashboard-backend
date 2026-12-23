// Reads settings from the environment and stops early if something required is missing.
function loadConfig(env = process.env) {
  const missing = ['JWT_SECRET', 'TOKEN_ENCRYPTION_KEY'].filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}. See .env.example.`);
  }

  const encryptionKey = Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'base64');
  if (encryptionKey.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as base64. See .env.example.');
  }

  return {
    port: Number(env.PORT) || 3000,
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/github_dashboard',
    frontendUrl: env.FRONTEND_URL || 'http://localhost:4200',
    jwtSecret: env.JWT_SECRET,
    encryptionKey,
    secureCookies: env.NODE_ENV === 'production',
    demoMode: env.DEMO_MODE === 'true',
    github: {
      clientId: env.GITHUB_CLIENT_ID || '',
      clientSecret: env.GITHUB_CLIENT_SECRET || '',
      redirectUrl: env.GITHUB_REDIRECT_URL || 'http://localhost:3000/api/auth/github/callback',
      scopes: env.GITHUB_SCOPES || 'read:user read:org',
    },
  };
}

module.exports = { loadConfig };
