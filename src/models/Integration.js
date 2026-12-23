const mongoose = require('mongoose');

// One connected GitHub account.
const integrationSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    provider: { type: String, required: true, default: 'github' },
    // Encrypted (see lib/tokenCipher.js) and left out of queries unless asked for.
    accessToken: { type: String, select: false },
    isDemo: { type: Boolean, default: false },
    userInfo: {
      login: String,
      name: String,
      email: String,
      avatar_url: String,
      company: String,
      location: String,
    },
    connectedAt: { type: Date, default: Date.now },
    lastSyncAt: Date,
  },
  { timestamps: true }
);

integrationSchema.index({ userId: 1, provider: 1 }, { unique: true });

module.exports = mongoose.model('Integration', integrationSchema);
