const axios = require('axios');

const API_URL = 'https://api.github.com';
const PER_PAGE = 100;

// All calls to GitHub are here, so tests can pass in a fake version.
function createGithubClient(config) {
  const get = async (path, token, params) => {
    const { data } = await axios.get(`${API_URL}${path}`, {
      params,
      timeout: 30000,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    return data;
  };

  return {
    async exchangeCode(code) {
      const { data } = await axios.post(
        'https://github.com/login/oauth/access_token',
        {
          client_id: config.clientId,
          client_secret: config.clientSecret,
          redirect_uri: config.redirectUrl,
          code,
        },
        { headers: { Accept: 'application/json' }, timeout: 30000 }
      );
      if (!data.access_token) throw new Error('GitHub did not return an access token');
      return data.access_token;
    },

    getUser: (token) => get('/user', token),

    // Reads up to maxPages pages, stopping at the first one that is not full.
    async list(path, token, { maxPages, params = {} }) {
      const items = [];
      for (let page = 1; page <= maxPages; page++) {
        const batch = await get(path, token, { ...params, per_page: PER_PAGE, page });
        items.push(...batch);
        if (batch.length < PER_PAGE) break;
      }
      return items;
    },
  };
}

module.exports = { createGithubClient };
