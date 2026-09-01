/* ── Epiphany shared utilities ─────────────────────────────────────────── */

const EPIPHANY_MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 166 202" aria-hidden="true">
  <path d="M 49.01 141.59 C49.01,138.15 51.09,131.62 52.78,129.72 C53.65,128.74 56.31,127.45 58.68,126.85 C61.06,126.25 62.99,125.48 62.99,125.13 C62.98,124.78 59.56,122.52 55.39,120.11 C48.10,115.88 47.83,115.59 48.42,112.66 C50.31,103.18 51.01,101.90 55.31,99.95 C57.61,98.90 60.29,98.03 61.25,98.02 C64.48,97.98 63.02,96.52 55.37,92.16 L 47.77 87.83 L 48.44 82.74 C49.24,76.71 50.30,74.49 53.29,72.58 C55.50,71.17 108.87,56.53 109.50,57.17 C110.06,57.73 107.54,67.37 106.21,69.73 C104.89,72.08 102.60,72.88 79.10,79.23 L 66.69 82.59 L 73.77 86.79 C81.31,91.28 84.11,91.76 91.60,89.87 C94.06,89.25 96.31,88.98 96.60,89.26 C97.62,90.29 94.03,101.53 92.20,103.03 C91.17,103.87 85.31,105.84 79.17,107.41 C73.02,108.99 68.01,110.55 68.02,110.89 C68.05,111.76 80.06,118.59 82.72,119.25 C83.94,119.55 90.63,118.29 97.59,116.46 L 110.24 113.12 L 109.58 118.31 C108.51,126.78 107.00,128.04 93.41,131.77 C51.40,143.31 49.00,143.84 49.01,141.59 ZM 73.21 122.96 C75.26,122.39 77.18,121.52 77.49,121.02 C78.04,120.12 68.12,113.81 64.18,112.56 C61.41,111.68 54.00,113.73 54.00,115.38 C54.00,116.09 55.01,117.19 56.25,117.82 C57.49,118.45 60.52,120.09 62.98,121.48 C68.08,124.34 68.17,124.36 73.21,122.96 ZM 72.60 94.87 C75.07,94.25 76.92,93.24 76.72,92.62 C76.52,92.00 73.37,89.77 69.73,87.65 C64.07,84.37 62.53,83.90 59.28,84.45 C57.18,84.81 54.79,85.53 53.98,86.06 C52.74,86.86 52.91,87.33 55.00,88.95 C57.23,90.68 66.86,96.00 67.76,96.00 C67.95,96.00 70.13,95.49 72.60,94.87 Z" fill="currentColor"/>
</svg>`;

function icon(paths, size) {
  const s = size || 20;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const ICONS = {
  home:     '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  map:      '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>',
  bag:      '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  book:     '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  bell:     '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  user:     '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  arrowLeft:'<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  chevRight:'<polyline points="9 18 15 12 9 6"/>',
  pin:      '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  star:     '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  clock:    '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  search:   '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  logout:   '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  gift:     '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
  help:     '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  ticket:   '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"/>',
  externalLink: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
};

/* ── Session ─────────────────────────────────────────────────────────────── */
function getUser() {
  try { return JSON.parse(localStorage.getItem('epiphany_user') || 'null'); } catch { return null; }
}

function setSession(token, user) {
  localStorage.setItem('epiphany_token', token);
  localStorage.setItem('epiphany_user', JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem('epiphany_token');
  localStorage.removeItem('epiphany_user');
}

function requireAuth() {
  if (!localStorage.getItem('epiphany_token')) {
    window.location.href = 'auth.html';
  }
}

function requireGuest() {
  if (localStorage.getItem('epiphany_token')) {
    window.location.href = 'dashboard.html';
  }
}

/* ── Toast ───────────────────────────────────────────────────────────────── */
function showToast(msg, type) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.className = 'toast show' + (type === 'error' ? ' err' : type === 'ok' ? ' ok' : '');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.className = 'toast'; }, 3200);
}

/* ── Header ──────────────────────────────────────────────────────────────── */
function renderHeader(el, opts) {
  if (!el) return;
  opts = opts || {};
  const back = opts.back
    ? `<button class="header-back" onclick="${opts.back}">${icon(ICONS.arrowLeft, 18)}</button>` : '';
  const actions = (opts.showBell || opts.showUser) ? `
    <div class="header-actions">
      ${opts.showBell ? `<button class="header-icon-btn" title="Notifications">${icon(ICONS.bell, 18)}</button>` : ''}
      ${opts.showUser ? `<a href="profile.html" class="header-icon-btn" style="font-size:.75rem;font-weight:700;background:rgba(255,255,255,.2);">${userInitials((opts.user && opts.user.name) || '')}</a>` : ''}
    </div>` : '';
  el.className = 'app-header';
  el.innerHTML = `
    <div class="header-row">
      ${back}
      <button class="header-logo-btn" onclick="window.location.href='dashboard.html'">
        <span class="header-logo-svg">${EPIPHANY_MARK}</span>
        <div>
          <div class="header-title">${opts.title || 'Epiphany'}</div>
          ${opts.subtitle ? `<div class="header-sub">${opts.subtitle}</div>` : ''}
        </div>
      </button>
      ${actions}
    </div>
    ${opts.extra || ''}`;
  // Adjust body padding to actual header height
  requestAnimationFrame(() => {
    if (document.body.classList.contains('app-page')) {
      document.body.style.paddingTop = el.offsetHeight + 'px';
    }
  });
}

/* ── Bottom Nav ──────────────────────────────────────────────────────────── */
const NAV_ITEMS = [
  { key: 'dashboard',   label: 'Home',       href: 'dashboard.html',   ico: ICONS.home },
  { key: 'tourism',     label: 'Tourism',    href: 'tourism.html',     ico: ICONS.map },
  { key: 'marketplace', label: 'Shop',       href: 'marketplace.html', ico: ICONS.bag },
  { key: 'events',      label: 'Events',     href: 'events.html',      ico: ICONS.calendar },
  { key: 'articles',    label: 'Articles',   href: 'articles.html',    ico: ICONS.book },
];

function renderNav(el, active) {
  if (!el) return;
  el.className = 'bottom-nav';
  el.innerHTML = NAV_ITEMS.map(n => `
    <a href="${n.href}" class="nav-item${active === n.key ? ' active' : ''}">
      ${icon(n.ico, 20)}
      <span>${n.label}</span>
    </a>`).join('');
}

/* ── Formatters ──────────────────────────────────────────────────────────── */
function fmtRWF(n) {
  if (n == null) return '—';
  return 'RWF ' + Number(n).toLocaleString('en-RW');
}

function fmtDate(d) {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-RW', { year: 'numeric', month: 'short', day: 'numeric' });
}

function timeAgo(d) {
  if (!d) return '';
  const s = Math.floor((Date.now() - new Date(d)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 604800) return Math.floor(s / 86400) + 'd ago';
  return fmtDate(d);
}

function userInitials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

function mapsUrl(address) {
  return 'https://www.google.com/maps/search/' + encodeURIComponent(address);
}

/* ── Skeletons ───────────────────────────────────────────────────────────── */
function skeletons(n, cls) {
  return Array.from({ length: n }, () =>
    `<div class="skeleton ${cls || ''}" style="height:120px;border-radius:var(--r);"></div>`
  ).join('');
}
