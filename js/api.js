/**
 * Epiphany API client
 * Set API_BASE to your server URL, e.g. 'https://api.epiphany.rw'
 * All protected endpoints send: Authorization: Bearer <token>
 */
const API_BASE = '';

async function request(path, opts = {}) {
  const token = localStorage.getItem('epiphany_token');
  const headers = { 'Content-Type': 'application/json', ...opts.headers };
  if (token) headers['Authorization'] = 'Bearer ' + token;

  let res;
  try {
    res = await fetch(API_BASE + path, { ...opts, headers });
  } catch (e) {
    throw new Error('Network error — check your connection');
  }

  if (res.status === 401) {
    localStorage.removeItem('epiphany_token');
    localStorage.removeItem('epiphany_user');
    window.location.href = '/auth.html';
    return;
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || body.error || 'Request failed');
  return body;
}

const api = {
  /* ── Auth ─────────────────────────────────────────────────────────── */
  auth: {
    login:  (email, password) =>
      request('/api/auth/login',  { method: 'POST', body: JSON.stringify({ email, password }) }),
    signup: (email, password) =>
      request('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, password }) }),
    logout: () =>
      request('/api/auth/logout', { method: 'POST' }),
    googleUrl: () => API_BASE + '/api/auth/google',
  },

  /* ── Events ───────────────────────────────────────────────────────── */
  events: {
    list: (category) => {
      const q = category && category !== 'All' ? '?category=' + encodeURIComponent(category) : '';
      return request('/api/events' + q);
    },
  },

  /* ── Marketplace ──────────────────────────────────────────────────── */
  marketplace: {
    list: (category, search) => {
      const p = new URLSearchParams();
      if (category && category !== 'All') p.set('category', category);
      if (search) p.set('search', search);
      const q = p.toString() ? '?' + p : '';
      return request('/api/marketplace' + q);
    },
  },

  /* ── Tourism ──────────────────────────────────────────────────────── */
  tourism: {
    list: (category) => {
      const q = category && category !== 'All' ? '?category=' + encodeURIComponent(category) : '';
      return request('/api/tourism' + q);
    },
    itineraries: () => request('/api/tourism/itineraries'),
    hotels:      () => request('/api/tourism/hotels'),
  },

  /* ── Articles ─────────────────────────────────────────────────────── */
  articles: {
    list: (category) => {
      const q = category && category !== 'All' ? '?category=' + encodeURIComponent(category) : '';
      return request('/api/articles' + q);
    },
  },

  /* ── Profile ──────────────────────────────────────────────────────── */
  profile: {
    get:    ()     => request('/api/profile'),
    update: (data) => request('/api/profile', { method: 'PUT', body: JSON.stringify(data) }),
  },
};
