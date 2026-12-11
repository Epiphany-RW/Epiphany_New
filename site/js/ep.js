/* Epiphany web app.
 * Visitors browse with no account. Registering for an event, booking a visit or
 * ordering an item needs a sign-in. From the account page anyone can become an
 * operator and post events, places and things to sell through one flow, which
 * an automatic check approves or rejects on the spot.
 *
 * There is no backend yet: accounts, bookings and posted listings live in this
 * browser's localStorage. The automatic check here is a stand-in written as
 * plain rules; the real one will run on the server with an AI model.
 */
(() => {
  'use strict';

  /* ── Constants ─────────────────────────────────────────────────────────── */
  const TYPES = {
    event: { label: 'Event', plural: 'Events', action: 'Register', verb: 'registered' },
    place: { label: 'Place', plural: 'Places', action: 'Book a visit', verb: 'booked' },
    item:  { label: 'For sale', plural: 'Shop', action: 'Order', verb: 'ordered' },
  };
  const CATEGORIES = {
    event: ['Music', 'Arts & culture', 'Food & drink', 'Sports', 'Business & tech', 'Community', 'Nightlife', 'Family'],
    place: ['Nature & parks', 'History & memorials', 'Museums & galleries', 'Markets', 'Restaurants & cafés', 'Hotels & stays', 'Day trips'],
    item:  ['Crafts & art', 'Fashion', 'Food & coffee', 'Home', 'Beauty', 'Electronics', 'Other'],
  };
  const KIGALI = { lat: -1.9500, lng: 30.0900 };
  const K = { users: 'ep_users', session: 'ep_session', listings: 'ep_listings', removed: 'ep_removed', bookings: 'ep_bookings', pos: 'ep_pos' };

  /* ── Small helpers ─────────────────────────────────────────────────────── */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const uid = (p) => p + '-' + Math.random().toString(36).slice(2, 9);
  const qs = (k) => new URLSearchParams(location.search).get(k);
  const here = () => location.pathname.split('/').pop() + location.search;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const fmtPrice = (p) => (p === 0 ? 'Free' : p == null ? '' : 'RWF ' + Number(p).toLocaleString('en-US'));
  const fmtDate = (iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function km(a, b) {
    const R = 6371, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const fmtKm = (d) => (d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(d < 10 ? 1 : 0) + ' km');

  async function sha(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  /* ── Accounts ──────────────────────────────────────────────────────────── */
  const users = () => load(K.users, []);
  const me = () => users().find((u) => u.id === load(K.session, null)) || null;
  function saveUser(u) { const all = users().filter((x) => x.id !== u.id); all.push(u); save(K.users, all); }
  function signOut() { localStorage.removeItem(K.session); location.href = 'index.html'; }
  function needLogin(next = here()) { location.href = 'login.html?next=' + encodeURIComponent(next); }

  /* ── Listings ──────────────────────────────────────────────────────────── */
  let seedCache = null;
  async function seed() {
    if (seedCache) return seedCache;
    try {
      const res = await fetch('data/listings.json');
      const data = await res.json();
      const today = new Date();
      seedCache = data.listings.map((l) => {
        if (l.daysFromNow != null) {
          const d = new Date(today); d.setDate(d.getDate() + l.daysFromNow);
          const [h, m] = (l.time || '18:00').split(':'); d.setHours(+h, +m, 0, 0);
          l.date = d.toISOString();
        }
        l.status = 'live';
        return l;
      });
    } catch { seedCache = []; }
    return seedCache;
  }
  async function allListings({ includeHidden = false } = {}) {
    const removed = load(K.removed, []);
    const list = [...(await seed()), ...load(K.listings, [])];
    return includeHidden ? list : list.filter((l) => l.status === 'live' && !removed.includes(l.id));
  }
  async function getListing(id) { return (await allListings({ includeHidden: true })).find((l) => l.id === id); }
  function saveListing(l) { const all = load(K.listings, []).filter((x) => x.id !== l.id); all.push(l); save(K.listings, all); }

  /* ── Location ──────────────────────────────────────────────────────────── */
  const myPos = () => load(K.pos, null);
  function locate() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => { const pos = { lat: p.coords.latitude, lng: p.coords.longitude }; save(K.pos, pos); resolve(pos); },
        () => resolve(null), { timeout: 8000 });
    });
  }

  /* ── Shared chrome: header, bottom nav, footer ─────────────────────────── */
  const ICON = {
    home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
    plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    ticket: '<path d="M3 9a3 3 0 0 0 0 6v3a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-3a3 3 0 0 1 0-6V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z"/><path d="M14 5v14" stroke-dasharray="2 2"/>',
    bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/>',
    wallet: '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20M16 15h2"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z"/>',
    external: '<path d="M14 3h7v7M21 3l-9 9M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    palette: '<circle cx="12" cy="12" r="10"/><circle cx="8" cy="9" r="1.2"/><circle cx="12" cy="7" r="1.2"/><circle cx="16" cy="9" r="1.2"/><path d="M12 22a3 3 0 0 1 0-6h2a3 3 0 0 0 3-3"/>',
    food: '<path d="M3 2v7a3 3 0 0 0 6 0V2M6 2v20M21 15V2a5 5 0 0 0-5 5v6h5zM21 15v7"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M22 21c0-3-2-5-4-5.6"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
    tree: '<path d="M12 22v-6M7 16h10L12 3z"/><path d="M8 11h8"/>',
    landmark: '<path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2 20 7H4z"/>',
    frame: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    store: '<path d="M3 9 5 3h14l2 6M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM5 13v8h14v-8"/>',
    coffee: '<path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v3M10 2v3M14 2v3"/>',
    bed: '<path d="M2 20V8M2 16h20v4M22 16v-4a3 3 0 0 0-3-3h-8v7M6 12a2 2 0 1 0 0-.01"/>',
    compass: '<circle cx="12" cy="12" r="10"/><path d="m16 8-2 6-6 2 2-6z"/>',
    shirt: '<path d="M20.4 6.6 16 3a4 4 0 0 1-8 0L3.6 6.6l2 4L8 9.5V21h8V9.5l2.4 1.1z"/>',
    sofa: '<path d="M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2zM5 18v2M19 18v2"/>',
    sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };
  const CAT_ICON = {
    'Music': 'music', 'Arts & culture': 'palette', 'Food & drink': 'food', 'Sports': 'trophy', 'Business & tech': 'briefcase', 'Community': 'users', 'Nightlife': 'moon', 'Family': 'heart',
    'Nature & parks': 'tree', 'History & memorials': 'landmark', 'Museums & galleries': 'frame', 'Markets': 'store', 'Restaurants & cafés': 'coffee', 'Hotels & stays': 'bed', 'Day trips': 'compass',
    'Crafts & art': 'palette', 'Fashion': 'shirt', 'Food & coffee': 'coffee', 'Home': 'sofa', 'Beauty': 'sparkles', 'Electronics': 'phone', 'Other': 'box',
  };
  const TYPE_ICON = { event: 'ticket', place: 'pin', item: 'bag' };
  const icon = (n, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
  const LOGO = '<svg width="28" height="28" viewBox="40 50 80 100" aria-hidden="true"><path fill="currentColor" d="M49 141.6c0-3.4 2.1-10 3.8-11.9.9-1 3.5-2.3 5.9-2.9 2.4-.6 4.3-1.4 4.3-1.7 0-.4-3.4-2.6-7.6-5-7.3-4.2-7.6-4.5-7-7.4 1.9-9.5 2.6-10.8 6.9-12.7 2.3-1.1 5-1.9 6-1.9 3.2 0 1.8-1.5-5.9-5.9l-7.6-4.3.7-5.1c.8-6 1.9-8.2 4.9-10.2 2.2-1.4 55.6-16 56.2-15.4.6.6-2 10.2-3.3 12.6-1.3 2.3-3.6 3.1-27.1 9.5l-12.4 3.4 7.1 4.2c7.5 4.5 10.3 5 17.8 3.1 2.5-.6 4.7-.9 5-.6 1 1-2.6 12.3-4.4 13.8-1 .8-6.9 2.8-13 4.4-6.2 1.6-11.2 3.1-11.2 3.5 0 .9 12 7.7 14.7 8.4 1.2.3 7.9-1 14.9-2.8l12.6-3.3-.7 5.2c-1.1 8.5-2.6 9.7-16.2 13.5-42 11.5-44.4 12-44.4 9.8z"/></svg>';

  const initials = (name) => (name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  /* Uses the original Epiphany app shell: blue .app-header and .bottom-nav. */
  /* One header for every page: the same blue .site-nav as the home page. */
  function chrome(active) {
    const u = me();
    const head = $('#ep-header');
    if (head) {
      head.className = 'site-nav';
      const cur = (k) => (active === k ? ' aria-current="page"' : '');
      head.innerHTML = `
        <a href="index.html" class="site-nav-logo" style="text-decoration:none;color:#fff;">${LOGO.replace('width="28" height="28"', 'width="32" height="32"')}Epiphany</a>
        <div class="site-nav-links">
          <a href="index.html?type=event#whats-on">Events</a>
          <a href="index.html?type=place#whats-on">Places</a>
          <a href="index.html?type=item#whats-on">Shop</a>
          <a href="map.html"${cur('map')}>Map</a>
          <a href="post.html"${cur('post')}>Post a listing</a>
        </div>
        ${u ? `<a href="account.html" class="btn btn-gold btn-sm">${esc(u.name.split(' ')[0])}</a>`
            : document.body.dataset.page === 'login' ? '<span></span>' : `<a href="login.html?next=${encodeURIComponent(here())}" class="btn btn-gold btn-sm">Sign in</a>`}`;
    }
    const navEl = $('#nav-account');
    if (navEl && u) { navEl.textContent = u.name.split(' ')[0]; navEl.href = 'account.html'; }
    const nav = document.createElement('nav');
    nav.className = 'bottom-nav';
    nav.setAttribute('aria-label', 'App');
    nav.innerHTML = [['home', 'index.html', 'Home'], ['map', 'map.html', 'Map'], ['plus', 'post.html', 'Post'], ['user', u ? 'account.html' : 'login.html', u ? 'Account' : 'Sign in']]
      .map(([i, h, t]) => `<a href="${h}" class="nav-item${active === i || (active === 'post' && i === 'plus') || (active === 'account' && i === 'user') ? ' active' : ''}">${icon(i, 20)}<span>${t}</span></a>`).join('');
    document.body.append(nav);
    const foot = $('#ep-footer');
    if (foot) {
      foot.className = 'ep-foot';
      foot.innerHTML = `<div class="ep-foot-in"><span>&copy; ${new Date().getFullYear()} Epiphany · Kigali, Rwanda</span>
        <nav><a href="index.html#whats-on">What's on</a><a href="map.html">Map</a><a href="post.html">Post a listing</a><a href="privacy.html">Privacy policy</a></nav></div>`;
    }
  }

  /* ── Cards ─────────────────────────────────────────────────────────────── */
  function metaLine(l, pos) {
    const bits = [];
    if (l.type === 'event' && l.date) bits.push(fmtDate(l.date));
    if (l.type !== 'event') bits.push(esc(l.category));
    if (l.type === 'item' && l.price != null) bits.push(fmtPrice(l.price));
    if (l.type === 'event' && l.price != null) bits.push(fmtPrice(l.price));
    if (pos && l.location) bits.push(fmtKm(km(pos, l.location)) + ' away');
    else if (l.location) bits.push(esc(l.location.name));
    return bits.join(' · ');
  }
  /* No verified photo yet: branded artwork (gradient, logo watermark, category icon) instead of a broken/stock image. */
  const creditText = (c) => (c ? `Photo: ${c.author}, ${c.license}, via Wikimedia Commons` : '');
  const pic = (l, alt = '', lazy = true) => (l.image
    ? `<img src="${esc(l.image)}" alt="${esc(alt)}"${l.photoCredit ? ` title="${esc(creditText(l.photoCredit))}"` : ''}${lazy ? ' loading="lazy"' : ''}>`
    : '<div class="ep-nophoto" aria-hidden="true"></div>');
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const pricePill = (l) => (l.price === 0 ? '<span class="ep-price ep-price-free">Free</span>'
    : l.price > 0 ? `<span class="ep-price">${l.type === 'event' ? 'From ' : ''}${fmtPrice(l.price)}</span>` : '');
  function card(l, pos) {
    const d = l.type === 'event' && l.date ? new Date(l.date) : null;
    const dist = pos && l.location?.lat != null ? fmtKm(km(pos, l.location)) : '';
    const by = l.operator ? `<span class="ep-by"><span class="ep-mini-av">${esc(initials(l.operator.name))}</span>${esc(l.operator.name)}</span>`
      : l.source === 'scraped' ? `<span class="ep-by ep-by-web">${icon('globe', 14)}Found on the web</span>`
      : `<span class="ep-by ep-by-web">${icon('shield', 14)}Verified place</span>`;
    return `<a class="ep-card" href="listing.html?id=${encodeURIComponent(l.id)}">
      <div class="ep-card-img">${pic(l)}
        ${d ? `<div class="ep-datechip"><b>${d.getDate()}</b><span>${MONTH[d.getMonth()]}</span></div>` : ''}
        ${pricePill(l)}</div>
      <div class="ep-card-body">
        <p class="ep-card-cat">${icon(CAT_ICON[l.category] || TYPE_ICON[l.type], 14)}${esc(l.category)}</p>
        <h3>${esc(l.title)}</h3>
        <ul class="ep-card-meta">
          ${d ? `<li>${icon('clock', 14)}${fmtDay(l.date)} · ${fmtTime(l.date)}</li>` : ''}
          ${l.location ? `<li>${icon('pin', 14)}${esc(l.location.name)}${dist ? ` <em>· ${dist}</em>` : ''}</li>` : ''}
        </ul>
        <div class="ep-card-foot">${by}${l.operator?.whatsapp ? `<span class="ep-wa-dot" title="On WhatsApp">${icon('chat', 13)}</span>` : ''}</div>
      </div></a>`;
  }

  /* ── Map (vanilla OpenStreetMap tiles, no library) ─────────────────────── */
  function makeMap(el, { center = KIGALI, zoom = 13, pins = [], onPin, onTap, me: mePos } = {}) {
    const T = 256;
    let z = zoom;
    const proj = (lat, lng, zz) => {
      const s = T * 2 ** zz, sin = Math.sin(lat * Math.PI / 180);
      return { x: (lng + 180) / 360 * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
    };
    const unproj = (x, y, zz) => {
      const s = T * 2 ** zz, n = Math.PI - 2 * Math.PI * y / s;
      return { lat: 180 / Math.PI * Math.atan(Math.sinh(n)), lng: x / s * 360 - 180 };
    };
    let c = proj(center.lat, center.lng, z);
    el.classList.add('ep-map');
    el.innerHTML = `<div class="ep-map-pane"></div>
      <div class="ep-map-zoom"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">−</button></div>
      <p class="ep-map-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></p>`;
    const pane = $('.ep-map-pane', el);
    let current = pins;

    function draw() {
      const w = el.clientWidth, h = el.clientHeight, x0 = c.x - w / 2, y0 = c.y - h / 2, n = 2 ** z;
      let html = '';
      for (let tx = Math.floor(x0 / T); tx <= Math.floor((x0 + w) / T); tx++) {
        for (let ty = Math.floor(y0 / T); ty <= Math.floor((y0 + h) / T); ty++) {
          if (ty < 0 || ty >= n) continue;
          html += `<img class="ep-tile" alt="" src="https://tile.openstreetmap.org/${z}/${((tx % n) + n) % n}/${ty}.png" style="left:${tx * T - x0}px;top:${ty * T - y0}px">`;
        }
      }
      current.forEach((p, i) => {
        const q = proj(p.location.lat, p.location.lng, z);
        html += `<button type="button" class="ep-pin ep-t-${p.type}" data-i="${i}" style="left:${q.x - x0}px;top:${q.y - y0}px" aria-label="${esc(p.title)}"></button>`;
      });
      if (mePos) { const q = proj(mePos.lat, mePos.lng, z); html += `<span class="ep-me" style="left:${q.x - x0}px;top:${q.y - y0}px"></span>`; }
      pane.style.transform = '';
      pane.innerHTML = html;
    }

    let drag = null, moved = 0;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.ep-map-zoom,.ep-map-attr')) return;
      drag = { x: e.clientX, y: e.clientY }; moved = 0; el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      pane.style.transform = `translate(${dx}px,${dy}px)`;
    });
    el.addEventListener('pointerup', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = null;
      if (moved > 4) { c = { x: c.x - dx, y: c.y - dy }; draw(); return; }
      pane.style.transform = '';
      const pin = document.elementFromPoint(e.clientX, e.clientY)?.closest('.ep-pin');
      if (pin && onPin) return onPin(current[+pin.dataset.i]);
      if (onTap) {
        const r = el.getBoundingClientRect();
        onTap(unproj(c.x - r.width / 2 + (e.clientX - r.left), c.y - r.height / 2 + (e.clientY - r.top), z));
      }
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-z]'); if (!b) return;
      const ctr = unproj(c.x, c.y, z); z = Math.min(18, Math.max(6, z + +b.dataset.z)); c = proj(ctr.lat, ctr.lng, z); draw();
    });
    window.addEventListener('resize', draw);
    draw();
    return {
      setPins(p) { current = p; draw(); },
      setMe(p) { mePos = p; draw(); },
      center(p, zz = z) { z = zz; c = proj(p.lat, p.lng, z); draw(); },
    };
  }

  /* ── The automatic check (stand-in for the AI agent) ───────────────────── */
  const BANNED = ['guaranteed profit', 'double your money', 'betting', 'casino', 'loan', 'crypto', 'investment opportunity', 'weapon', 'drugs', 'click here'];
  function checkListing(l) {
    const fixes = [];
    const text = `${l.title} ${l.description}`.toLowerCase();
    if (!l.title || l.title.trim().length < 6) fixes.push('Give it a clearer title (at least 6 characters) that says what it is.');
    if (l.title && l.title.length > 80) fixes.push('Shorten the title to 80 characters or fewer.');
    if (l.title && l.title.length > 8 && l.title === l.title.toUpperCase()) fixes.push('Write the title in normal case, not ALL CAPS.');
    if (!l.description || l.description.trim().length < 40) fixes.push('Describe it in at least a couple of sentences (40+ characters): what it is, who it is for, what to expect.');
    if (!CATEGORIES[l.type]?.includes(l.category)) fixes.push('Pick a category.');
    if (!l.image) fixes.push('Add a real photo of the event, place or item.');
    if (!l.location || l.location.lat == null || !l.location.name) fixes.push('Set the location: type the area name and tap the map to drop the pin.');
    if (l.type === 'event') {
      if (!l.date) fixes.push('Add the date and start time.');
      else if (new Date(l.date) < new Date()) fixes.push('The date is in the past. Events must be upcoming.');
    }
    if (l.type === 'item' && !(l.price > 0)) fixes.push('Add a price in RWF for the item.');
    if (l.price != null && (l.price < 0 || l.price > 50000000)) fixes.push('The price looks wrong. Enter it in RWF, numbers only.');
    const hit = BANNED.find((w) => text.includes(w));
    if (hit) fixes.push(`This looks like something we don't allow on Epiphany ("${hit}"). Listings must be events, places or goods.`);
    if (/(https?:\/\/|www\.)/i.test(l.description || '') && l.source !== 'scraped') fixes.push('Remove links from the description. People contact you through the buttons on the listing.');
    if (/\b0?7[2389]\d{7}\b|\+?250\s?7\d{8}/.test(text)) fixes.push('Remove phone numbers from the description. Your WhatsApp button shows automatically.');
    return { pass: fixes.length === 0, fixes };
  }
  async function runCheckScreen(listing) {
    const ov = document.createElement('div');
    ov.className = 'ep-check';
    ov.setAttribute('role', 'status');
    ov.innerHTML = `<div class="ep-check-box"><div class="ep-spin" aria-hidden="true"></div><h2>Checking your listing</h2><ul class="ep-check-steps"></ul></div>`;
    document.body.append(ov);
    const steps = ['Reading the title and description', 'Looking at the photo', 'Checking the date, price and place', 'Checking for spam, scams and things we don\'t allow'];
    const ul = $('.ep-check-steps', ov);
    for (const s of steps) { ul.insertAdjacentHTML('beforeend', `<li>${s}…</li>`); await sleep(650); ul.lastElementChild.classList.add('done'); }
    await sleep(300);
    const result = checkListing(listing);
    ov.remove();
    return result;
  }

  /* ── Page: Discover (home) ─────────────────────────────────────────────── */
  async function pageHome() {
    chrome('home');
    const all = await allListings();
    let pos = myPos();
    const st = { type: TYPES[qs('type')] ? qs('type') : 'all', cat: null, when: null, q: '', view: 'list' };
    const u = me();
    $('#hello').textContent = u ? `Hi ${u.name.split(' ')[0]}, what's on?` : "What's on in Rwanda";

    const types = $('#types'), cats = $('#cats'), whens = $('#whens'), out = $('#results');
    types.className = 'tabs-grid ep-typetabs';
    types.innerHTML = [['all', 'All'], ['event', 'Events'], ['place', 'Places'], ['item', 'Shop']]
      .map(([v, t]) => `<button type="button" class="tab-btn" data-v="${v}" aria-pressed="${v === st.type}">${t}</button>`).join('');
    $$('[data-jump-type]').forEach((a) => a.addEventListener('click', () => { st.type = a.dataset.jumpType; st.cat = null; st.when = null; render(); }));

    function renderFilters() {
      cats.innerHTML = st.type === 'all' ? '' :
        CATEGORIES[st.type].map((c) => `<button type="button" class="filter-chip${st.cat === c ? ' active' : ''}" data-c="${esc(c)}" aria-pressed="${st.cat === c}">${esc(c)}</button>`).join('');
      whens.innerHTML = st.type === 'event' ?
        [['today', 'Today'], ['weekend', 'This weekend'], ['week', 'Next 7 days']].map(([v, t]) => `<button type="button" class="filter-chip${st.when === v ? ' active' : ''}" data-w="${v}" aria-pressed="${st.when === v}">${t}</button>`).join('') : '';
      cats.hidden = !cats.innerHTML; whens.hidden = !whens.innerHTML;
    }
    function matches(l) {
      if (st.type !== 'all' && l.type !== st.type) return false;
      if (st.cat && l.category !== st.cat) return false;
      if (st.q && !`${l.title} ${l.description} ${l.category} ${l.location?.name}`.toLowerCase().includes(st.q)) return false;
      if (st.when && l.type === 'event') {
        const d = new Date(l.date), now = new Date(), end = new Date(now);
        if (st.when === 'today') { end.setHours(23, 59, 59); }
        if (st.when === 'week') end.setDate(end.getDate() + 7);
        if (st.when === 'weekend') {
          const sun = new Date(now); sun.setDate(now.getDate() + ((7 - now.getDay()) % 7)); sun.setHours(23, 59, 59);
          const fri = new Date(sun); fri.setDate(sun.getDate() - 2); fri.setHours(17, 0, 0);
          if (d < fri) return false;
          end.setTime(sun.getTime());
        }
        if (d > end) return false;
      }
      return true;
    }
    function sorted(list) {
      return [...list].sort((a, b) => {
        if (pos) return km(pos, a.location) - km(pos, b.location);
        if (a.type === 'event' && b.type === 'event') return new Date(a.date) - new Date(b.date);
        return 0;
      });
    }
    function render() {
      renderFilters();
      const list = sorted(all.filter(matches));
      if (st.type === 'all' && !st.q) {
        const row = (t, title) => {
          const items = list.filter((l) => l.type === t);
          return items.length ? `<section class="ep-row"><div class="ep-row-head"><h3 class="ep-row-title">${title}</h3><button type="button" class="ep-link" data-jump="${t}">See all ›</button></div>
            <div class="ep-scroller">${items.map((l) => card(l, pos)).join('')}</div></section>` : '';
        };
        const empty = (t, title, text) => list.some((l) => l.type === t) ? '' : `<section class="ep-row"><div class="ep-row-head"><h3 class="ep-row-title">${title}</h3></div>
          <div class="ep-emptycard"><p>${text}</p><a class="btn btn-gold" href="post.html?type=${t}">${t === 'event' ? 'Post an event' : 'List something to sell'}</a></div></section>`;
        out.innerHTML = row('event', 'Happening soon') + empty('event', 'Happening soon', 'No upcoming events yet. Organisers can post theirs for free and it goes live as soon as it passes the check.')
          + row('place', 'Places to go')
          + row('item', 'Things to buy') + empty('item', 'Things to buy', 'Nothing for sale yet. Makers and sellers can list products for free.');
      } else {
        out.innerHTML = list.length ? `<div class="ep-grid">${list.map((l) => card(l, pos)).join('')}</div>`
          : `<div class="ep-emptycard"><p>Nothing here yet${st.cat ? ' in ' + esc(st.cat) : ''}.</p><a class="btn btn-gold" href="post.html${st.type !== 'all' ? '?type=' + st.type : ''}">Post the first one</a></div>`;
      }
      $$('.tab-btn', types).forEach((b) => { b.setAttribute('aria-pressed', b.dataset.v === st.type); b.classList.toggle('active', b.dataset.v === st.type); });
    }
    types.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.type = b.dataset.v; st.cat = null; st.when = null; render(); });
    cats.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; st.cat = st.cat === b.dataset.c ? null : b.dataset.c; render(); });
    whens.addEventListener('click', (e) => { const b = e.target.closest('[data-w]'); if (!b) return; st.when = st.when === b.dataset.w ? null : b.dataset.w; render(); });
    out.addEventListener('click', (e) => { const b = e.target.closest('[data-jump]'); if (!b) return; st.type = b.dataset.jump; render(); types.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    $('#q').addEventListener('input', (e) => { st.q = e.target.value.trim().toLowerCase(); render(); });
    const near = $('#near');
    const setNear = () => { near.textContent = pos ? 'Nearest first ✓' : 'Near me'; near.setAttribute('aria-pressed', !!pos); };
    near.addEventListener('click', async () => {
      if (pos) { pos = null; localStorage.removeItem(K.pos); setNear(); return render(); }
      near.textContent = 'Finding you…'; pos = await locate();
      if (!pos) near.textContent = 'Location blocked'; else { setNear(); render(); }
    });
    setNear();
    render();
  }

  /* ── Page: Listing detail ──────────────────────────────────────────────── */
  async function pageListing() {
    chrome('home');
    const l = await getListing(qs('id'));
    const box = $('#listing');
    if (!l) { box.innerHTML = '<p class="ep-empty">This listing no longer exists. <a href="index.html">Back to Discover</a></p>'; return; }
    document.title = l.title + ' · Epiphany';
    const t = TYPES[l.type];
    const u = me();
    const mine = u && load(K.bookings, []).find((b) => b.userId === u.id && b.listingId === l.id);
    const scraped = l.source === 'scraped';
    const action = l.type === 'event' && l.price > 0 ? 'Get a ticket' : t.action;
    const row = (ic, main, sub) => `<li><span class="ep-row-ic">${icon(ic, 18)}</span><div><strong>${main}</strong>${sub ? `<span>${sub}</span>` : ''}</div></li>`;
    const dist = myPos() && l.location?.lat != null ? fmtKm(km(myPos(), l.location)) + ' from you' : '';
    const gmaps = l.location?.lat != null ? `https://www.google.com/maps/search/?api=1&query=${l.location.lat},${l.location.lng}` : '';
    const priceLabel = l.price === 0 ? 'Free' : l.price > 0 ? fmtPrice(l.price) : l.type === 'place' ? 'Check with the venue' : 'See organiser';
    box.innerHTML = `
      <div class="ep-dhero">${pic(l, l.title, false)}
        <div class="ep-dhero-shade"></div>
        <div class="ep-dhero-text">
          <p class="ep-card-cat">${icon(CAT_ICON[l.category] || TYPE_ICON[l.type], 14)}${t.label} · ${esc(l.category)}</p>
          <h1>${esc(l.title)}</h1>
        </div>
      </div>
      ${l.photoCredit ? `<p class="ep-credit">Photo: <a href="${esc(l.photoCredit.sourceUrl)}" target="_blank" rel="noopener">${esc(l.photoCredit.author)}</a>, <a href="${esc(l.photoCredit.licenseUrl)}" target="_blank" rel="noopener">${esc(l.photoCredit.license)}</a>, via Wikimedia Commons</p>` : ''}
      <div class="ep-detail">
        <ul class="ep-rows">
          ${l.type === 'event' && l.date ? row('calendar', fmtDay(l.date), 'Starts ' + fmtTime(l.date)) : ''}
          ${l.location ? row('pin', esc(l.location.name), [dist, gmaps ? `<a href="${gmaps}" target="_blank" rel="noopener">Directions</a>` : ''].filter(Boolean).join(' · ')) : ''}
          ${row('wallet', priceLabel, l.price > 0 ? (l.operator?.merchantCode ? 'Pay the organiser with MoMo' : 'Pay the organiser directly') : '')}
        </ul>

        <section class="ep-sec"><h2>About</h2><p class="ep-desc">${esc(l.description)}</p></section>

        <section class="ep-sec"><h2>${l.type === 'item' ? 'Seller' : l.type === 'place' ? 'Run by' : 'Organiser'}</h2>
          ${l.operator ? `<div class="ep-host"><span class="ep-avatar">${esc(initials(l.operator.name))}</span>
              <div><strong>${esc(l.operator.name)}</strong><span>${[l.operator.whatsapp ? 'Replies on WhatsApp' : '', l.operator.merchantCode ? 'Accepts MoMo Pay' : ''].filter(Boolean).join(' · ') || 'Operator on Epiphany'}</span></div>
              ${l.operator.whatsapp ? `<a class="ep-btn ep-btn-wa ep-btn-sm" href="https://wa.me/${esc(l.operator.whatsapp)}?text=${encodeURIComponent('Hi, I saw "' + l.title + '" on Epiphany.')}" target="_blank" rel="noopener">${icon('chat', 16)}WhatsApp</a>` : ''}</div>`
          : scraped ? `<div class="ep-host"><span class="ep-avatar ep-avatar-web">${icon('globe', 18)}</span><div><strong>${esc(l.sourceName || 'From the web')}</strong><span>Found by our scraper. The organiser isn't on Epiphany yet.</span></div>
              ${l.sourceUrl ? `<a class="ep-btn ep-btn-ghost ep-btn-sm" href="${esc(l.sourceUrl)}" target="_blank" rel="noopener">${icon('external', 15)}Source</a>` : ''}</div>`
          : `<div class="ep-host"><span class="ep-avatar ep-avatar-web">${icon('shield', 18)}</span><div><strong>Added by Epiphany</strong><span>A real place. Check hours and prices with them before you go.</span></div></div>`}
        </section>

        <section class="ep-sec"><h2>Location</h2><div class="ep-mini-map" id="mini-map"></div></section>
      </div>
      <div class="ep-actionbar">
        <div class="ep-actionbar-price"><strong>${l.type === 'place' && l.price == null ? 'Plan your visit' : priceLabel}</strong><span>${l.type === 'event' && l.date ? fmtDay(l.date) : l.type === 'place' ? 'Pick a day and how many people' : t.label}</span></div>
        ${mine ? `<a class="ep-btn ep-btn-gold" href="account.html">${icon('check', 18)}You've ${t.verb}</a>`
               : `<button type="button" class="ep-btn ep-btn-gold" id="act">${esc(action)}</button>`}
      </div>`;
    if (l.location) makeMap($('#mini-map'), { center: l.location, zoom: 14, pins: [l] });
    const act = $('#act');
    if (act) act.addEventListener('click', () => (me() ? openBooking(l) : needLogin(`listing.html?id=${encodeURIComponent(l.id)}&go=1`)));
    if (qs('go') && me() && act) openBooking(l);
  }

  function openBooking(l) {
    const t = TYPES[l.type];
    const u = me();
    const sheet = document.createElement('div');
    sheet.className = 'ep-sheet-wrap';
    const today = new Date().toISOString().slice(0, 10);
    sheet.innerHTML = `<form class="ep-sheet" aria-label="${esc(t.action)}">
      <h2>${l.type === 'event' ? 'Register for' : l.type === 'place' ? 'Book a visit to' : 'Order'} ${esc(l.title)}</h2>
      <label class="ep-field"><span>Your name</span><input name="name" required value="${esc(u.name)}"></label>
      ${l.type === 'place' ? `<label class="ep-field"><span>Day you plan to visit</span><input type="date" name="day" required min="${today}"></label>` : ''}
      <label class="ep-field"><span>${l.type === 'item' ? 'Quantity' : 'Number of people'}</span><input type="number" name="qty" min="1" max="20" value="1" required></label>
      ${l.type !== 'event' ? '<label class="ep-field"><span>Note for the ' + (l.type === 'item' ? 'seller' : 'venue') + ' (optional)</span><input name="note" maxlength="200"></label>' : ''}
      ${l.price > 0 ? `<p class="ep-note">Total: <strong id="total">${fmtPrice(l.price)}</strong>. You pay ${esc(l.operator?.name || 'the organiser')} directly${l.operator?.merchantCode ? ' with MoMo Pay' : ''}. Epiphany never takes your money.</p>` : ''}
      <div class="ep-row-btns"><button type="button" class="ep-btn ep-btn-ghost" data-close>Cancel</button><button class="ep-btn ep-btn-gold">Confirm</button></div>
    </form>`;
    document.body.append(sheet);
    const f = $('form', sheet);
    const qty = f.qty;
    qty.addEventListener('input', () => { const tot = $('#total', sheet); if (tot) tot.textContent = fmtPrice(l.price * (+qty.value || 1)); });
    sheet.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('[data-close]')) sheet.remove(); });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const b = { id: uid('b'), code: 'EP-' + Math.random().toString(36).slice(2, 6).toUpperCase(), userId: u.id, listingId: l.id, title: l.title, type: l.type,
        name: f.name.value, qty: +qty.value, day: f.day?.value || null, note: f.note?.value || '', at: new Date().toISOString() };
      const all = load(K.bookings, []); all.push(b); save(K.bookings, all);
      const actBtn = $('#act');
      if (actBtn) actBtn.outerHTML = `<a class="ep-btn ep-btn-gold" href="account.html">${icon('check', 18)}You've ${t.verb}</a>`;
      const total = l.price > 0 ? l.price * b.qty : 0;
      const op = l.operator;
      sheet.innerHTML = `<div class="ep-sheet ep-done">
        <div class="ep-tick" aria-hidden="true">✓</div>
        <h2>You're ${t.verb}</h2>
        <p>Your code is <strong class="ep-code">${b.code}</strong>. ${l.type === 'event' ? 'Show it at the door.' : 'Quote it when you contact them.'}</p>
        ${total && op?.merchantCode ? `<a class="ep-btn ep-btn-gold ep-btn-block" href="tel:*182*8*1*${encodeURIComponent(op.merchantCode)}%23">Pay ${fmtPrice(total)} with MoMo</a><p class="ep-small">Dials *182*8*1*${esc(op.merchantCode)}# on your phone.</p>` : ''}
        ${op?.whatsapp ? `<a class="ep-btn ep-btn-wa ep-btn-block" target="_blank" rel="noopener" href="https://wa.me/${esc(op.whatsapp)}?text=${encodeURIComponent(`Hi, I've ${t.verb} "${l.title}" on Epiphany. My code is ${b.code}.`)}">Message ${esc(op.name)} on WhatsApp</a>` : ''}
        ${l.source === 'scraped' && l.sourceUrl ? `<a class="ep-btn ep-btn-ghost ep-btn-block" target="_blank" rel="noopener" href="${esc(l.sourceUrl)}">Finish on the organiser's page</a>` : ''}
        <a class="ep-btn ep-btn-ghost ep-btn-block" href="account.html">See my bookings</a>
      </div>`;
    });
  }

  /* ── Page: Map ─────────────────────────────────────────────────────────── */
  async function pageMap() {
    chrome('map');
    const all = await allListings();
    let type = 'all';
    const peek = $('#peek');
    const map = makeMap($('#bigmap'), { zoom: 13, pins: all, me: myPos(), onPin: (l) => { peek.innerHTML = card(l, myPos()); peek.hidden = false; }, onTap: () => { peek.hidden = true; } });
    $('#maptypes').addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      type = b.dataset.v; $$('[data-v]', e.currentTarget).forEach((x) => x.setAttribute('aria-pressed', x === b));
      map.setPins(type === 'all' ? all : all.filter((l) => l.type === type)); peek.hidden = true;
    });
    $('#locate').addEventListener('click', async (e) => {
      e.currentTarget.textContent = 'Finding you…';
      const p = await locate();
      e.currentTarget.textContent = p ? 'Near me' : 'Location blocked';
      if (p) { map.setMe(p); map.center(p, 14); }
    });
    $('#kigali').addEventListener('click', () => map.center(KIGALI, 13));
    $('#rwanda').addEventListener('click', () => map.center({ lat: -1.95, lng: 29.9 }, 8));
  }

  /* ── Page: Sign in / create account ────────────────────────────────────── */
  function pageLogin() {
    chrome('account');
    const next = qs('next') || 'index.html';
    const safeNext = /^[a-z-]+\.html(\?.*)?$/i.test(next) ? next : 'index.html';
    if (me()) { location.replace(safeNext); return; }
    if (qs('next')) $('#why').hidden = false;
    const tabs = $('#auth-tabs');
    const show = (m) => { $$('[data-m]', tabs).forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === m)); $('#signin').hidden = m !== 'in'; $('#signup').hidden = m !== 'up'; };
    tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) show(b.dataset.m); });
    show(qs('mode') === 'up' ? 'up' : 'in');
    const err = (f, m) => { $('.ep-err', f).textContent = m; };

    $('#signin').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      const u = users().find((x) => x.email === f.email.value.trim().toLowerCase());
      if (!u || u.pw !== await sha(f.password.value)) return err(f, 'That email and password don\'t match an account in this browser.');
      save(K.session, u.id); location.href = safeNext;
    });
    $('#signup').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      const email = f.email.value.trim().toLowerCase();
      if (users().some((x) => x.email === email)) return err(f, 'There is already an account with that email. Sign in instead.');
      if (f.password.value.length < 8) return err(f, 'Use at least 8 characters for your password.');
      if (!f.consent.checked) return err(f, 'Please read and agree to the privacy policy to create an account.');
      const u = { id: uid('u'), name: f.name.value.trim(), email, pw: await sha(f.password.value), role: 'user', operator: null, consentAt: new Date().toISOString(), consentVersion: '2026-12-draft', createdAt: new Date().toISOString() };
      saveUser(u); save(K.session, u.id); location.href = safeNext;
    });
    /* Test accounts while there is no backend. Remove before launch. */
    const TEST = {
      visitor: { id: 'u-test-visitor', name: 'Test Visitor', email: 'visitor@test.invalid', role: 'user', operator: null },
      operator: { id: 'u-test-operator', name: 'Test Operator', email: 'operator@test.invalid', role: 'user',
        operator: { business: 'Test Events Co', kinds: ['event', 'place', 'item'], phone: '250780000000', whatsapp: '250780000000', merchantCode: '123456', since: new Date().toISOString() } },
      admin: { id: 'u-test-admin', name: 'Test Admin', email: 'admin@test.invalid', role: 'admin', operator: null },
    };
    $$('[data-test-login]').forEach((b) => b.addEventListener('click', () => {
      const t = TEST[b.dataset.testLogin];
      const u = users().find((x) => x.id === t.id) || { ...t, pw: '', consentAt: new Date().toISOString(), createdAt: new Date().toISOString() };
      saveUser(u); save(K.session, u.id);
      location.href = qs('next') ? safeNext : t.role === 'admin' ? 'admin.html' : t.operator ? 'account.html' : 'index.html';
    }));
  }

  /* ── Page: Account ─────────────────────────────────────────────────────── */
  async function pageAccount() {
    chrome('account');
    const u = me();
    if (!u) return needLogin();
    const bookings = load(K.bookings, []).filter((b) => b.userId === u.id).reverse();
    const mine = load(K.listings, []).filter((l) => l.ownerId === u.id).reverse();
    $('#account').innerHTML = `
      <div class="ep-profile"><span class="ep-avatar ep-avatar-lg">${esc(u.name[0] || '?').toUpperCase()}</span>
        <div><h1>${esc(u.name)}</h1><p class="ep-muted">${esc(u.email)}${u.role === 'admin' ? ' · Admin' : u.operator ? ' · Operator' : ''}</p></div></div>

      <section class="ep-panel"><h2>My bookings</h2>
        ${bookings.length ? `<ul class="ep-list">${bookings.map((b) => `<li><a href="listing.html?id=${encodeURIComponent(b.listingId)}"><strong>${esc(b.title)}</strong><span class="ep-muted">${TYPES[b.type].verb} · ${b.qty} ${b.type === 'item' ? 'item(s)' : 'people'}${b.day ? ' · ' + esc(b.day) : ''} · code ${b.code}</span></a></li>`).join('')}</ul>`
          : '<p class="ep-muted">Nothing yet. <a href="index.html">Find something to do</a>.</p>'}
      </section>

      ${u.operator ? `
      <section class="ep-panel"><div class="ep-row-head"><h2>My listings</h2><a class="ep-btn ep-btn-gold ep-btn-sm" href="post.html">+ Post a listing</a></div>
        <p class="ep-muted">${esc(u.operator.business)}${u.operator.whatsapp ? ' · WhatsApp on' : ''}${u.operator.merchantCode ? ' · MoMo code ' + esc(u.operator.merchantCode) : ''} · <a href="operator.html">edit</a></p>
        ${mine.length ? `<ul class="ep-list">${mine.map((l) => `<li><a href="${l.status === 'live' ? 'listing.html?id=' : 'post.html?edit='}${encodeURIComponent(l.id)}"><strong>${esc(l.title || 'Untitled')}</strong>
          <span class="ep-status ep-status-${l.status}">${l.status === 'live' ? 'Live' : 'Needs fixes'}</span></a></li>`).join('')}</ul>` : '<p class="ep-muted">You haven\'t posted anything yet.</p>'}
      </section>` : `
      <section class="ep-panel ep-become">
        <h2>Run events, a place or a shop?</h2>
        <p>Become an operator to post events, places and things to sell. People find you here and contact you on WhatsApp or pay you with MoMo. Free.</p>
        <a class="ep-btn ep-btn-gold" href="operator.html">Become an operator</a>
      </section>`}

      ${u.role === 'admin' ? '<section class="ep-panel"><h2>Admin</h2><a class="ep-btn ep-btn-ghost" href="admin.html">Open admin</a></section>' : ''}
      <p><a href="privacy.html">Privacy policy</a> · <button type="button" class="ep-link" id="out">Sign out</button></p>`;
    $('#out').addEventListener('click', signOut);
  }

  /* ── Page: Become an operator ──────────────────────────────────────────── */
  function pageOperator() {
    chrome('post');
    const u = me();
    if (!u) return needLogin();
    const f = $('#opform');
    const o = u.operator;
    if (o) { f.business.value = o.business; f.phone.value = o.phone; f.whatsapp.checked = !!o.whatsapp; f.merchant.value = o.merchantCode || ''; $$('[name=kinds]', f).forEach((c) => (c.checked = o.kinds.includes(c.value))); f.terms.checked = true; $('#op-title').textContent = 'Operator details'; }
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const kinds = $$('[name=kinds]:checked', f).map((c) => c.value);
      const err = $('.ep-err', f);
      const phone = f.phone.value.replace(/\D/g, '').replace(/^0(?=7)/, '');
      if (!kinds.length) return (err.textContent = 'Tick at least one thing you will post.');
      if (!/^(250)?7\d{8}$/.test(phone)) return (err.textContent = 'Enter a Rwandan mobile number, like 078 123 4567.');
      if (f.merchant.value && !/^\d{4,8}$/.test(f.merchant.value.trim())) return (err.textContent = 'A MoMo merchant code is 4 to 8 digits. Leave it empty if you don\'t have one.');
      if (!f.terms.checked) return (err.textContent = 'Please agree to the operator rules.');
      const full = phone.startsWith('250') ? phone : '250' + phone;
      u.operator = { business: f.business.value.trim(), kinds, phone: full, whatsapp: f.whatsapp.checked ? full : null, merchantCode: f.merchant.value.trim() || null, since: o?.since || new Date().toISOString() };
      saveUser(u);
      location.href = o ? 'account.html' : 'post.html';
    });
  }

  /* ── Page: Post a listing (events, places, items: one flow) ────────────── */
  async function pagePost() {
    chrome('post');
    const u = me();
    if (!u) { $('#post').innerHTML = `<div class="ep-panel ep-become"><h1>Post on Epiphany</h1><p>Sign in, then become an operator to post events, places and things to sell.</p><a class="ep-btn ep-btn-gold" href="login.html?next=operator.html">Sign in to start</a></div>`; return; }
    if (!u.operator) { location.replace('operator.html'); return; }
    const editing = qs('edit') ? load(K.listings, []).find((l) => l.id === qs('edit') && l.ownerId === u.id) : null;
    const d = editing || { type: qs('type') || null };
    const f = $('#postform');
    let pin = d.location?.lat != null ? { lat: d.location.lat, lng: d.location.lng } : null;
    let image = d.image || null;
    let currentId = editing?.id || null;
    let createdAt = editing?.createdAt || null;

    const typeBox = $('#ptype');
    const TYPE_CARDS = [
      ['event', 'An event', 'A concert, class, match, market day…'],
      ['place', 'A place', 'A restaurant, park, gallery, hotel…'],
      ['item', 'Something to sell', 'Crafts, clothes, coffee, anything you sell'],
    ];
    typeBox.innerHTML = TYPE_CARDS.map(([k, t, s]) => `<button type="button" class="ep-typecard ep-t-${k}" data-t="${k}" aria-pressed="${d.type === k}"><strong>${t}</strong><span>${s}</span></button>`).join('');

    function setType(t) {
      d.type = t;
      $$('.ep-typecard', typeBox).forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === t));
      f.hidden = false;
      f.category.innerHTML = '<option value="">Choose a category</option>' + CATEGORIES[t].map((c) => `<option ${d.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('');
      $('#f-date').hidden = t !== 'event';
      $('#price-label').textContent = t === 'item' ? 'Price (RWF)' : t === 'event' ? 'Ticket price (RWF, 0 if free)' : 'Typical price (RWF, optional)';
      f.price.required = t === 'item';
    }
    typeBox.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) setType(b.dataset.t); });

    if (editing) {
      f.title.value = editing.title || ''; f.description.value = editing.description || ''; f.place.value = editing.location?.name || '';
      if (editing.price != null) f.price.value = editing.price;
      if (editing.date) f.date.value = new Date(new Date(editing.date).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
      if (image) $('#photo-prev').innerHTML = `<img src="${image}" alt="">`;
      if (editing.lastFixes) showResult({ pass: false, fixes: editing.lastFixes }, true);
    }
    if (d.type) setType(d.type);

    const map = makeMap($('#pickmap'), { zoom: 13, center: pin || KIGALI, pins: pin ? [{ type: d.type || 'event', title: 'Your pin', location: pin }] : [],
      onTap: (p) => { pin = p; map.setPins([{ type: d.type || 'event', title: 'Your pin', location: pin }]); $('#pin-note').textContent = 'Pin set. Tap again to move it.'; } });
    if (pin) $('#pin-note').textContent = 'Pin set. Tap again to move it.';

    f.photo.addEventListener('change', async () => {
      const file = f.photo.files[0]; if (!file) return;
      image = await shrink(file, 960);
      $('#photo-prev').innerHTML = `<img src="${image}" alt="">`;
    });

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const l = {
        id: currentId || (currentId = uid('l')), ownerId: u.id, type: d.type, category: f.category.value, title: f.title.value.trim(), description: f.description.value.trim(),
        image, location: pin ? { name: f.place.value.trim(), lat: pin.lat, lng: pin.lng } : (f.place.value.trim() ? { name: f.place.value.trim() } : null),
        date: d.type === 'event' && f.date.value ? new Date(f.date.value).toISOString() : null,
        price: f.price.value === '' ? null : Number(f.price.value),
        operator: { name: u.operator.business, whatsapp: u.operator.whatsapp, merchantCode: u.operator.merchantCode },
        source: 'operator', demo: false, createdAt: createdAt || (createdAt = new Date().toISOString()),
      };
      const r = await runCheckScreen(l);
      l.status = r.pass ? 'live' : 'rejected';
      l.lastFixes = r.pass ? null : r.fixes;
      try { saveListing(l); } catch { r.pass = false; r.fixes = ['That photo is too large. Try a smaller one.']; }
      if (r.pass) location.href = `listing.html?id=${encodeURIComponent(l.id)}&new=1`;
      else { history.replaceState(null, '', 'post.html?edit=' + encodeURIComponent(l.id)); showResult(r); }
    });
  }
  function showResult(r, quiet) {
    const box = $('#result');
    box.hidden = false;
    box.innerHTML = `<h2>${quiet ? 'This listing needs fixes' : 'Not published yet'}</h2><p>Fix these and submit again. It goes live as soon as it passes.</p><ul>${r.fixes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (!quiet) box.scrollIntoView({ behavior: 'smooth' });
  }
  function shrink(file, max) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(img.src); resolve(cv.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(file);
    });
  }

  /* ── Page: Admin (Tobi and Sam) ────────────────────────────────────────── */
  async function pageAdmin() {
    chrome('account');
    const u = me();
    if (!u) return needLogin();
    if (u.role !== 'admin') { $('#admin').innerHTML = '<p class="ep-empty">Admins only. <a href="index.html">Back to Discover</a></p>'; return; }
    const tabs = $('#admin-tabs');
    let tab = 'listings';
    async function render() {
      $$('[data-a]', tabs).forEach((b) => b.setAttribute('aria-pressed', b.dataset.a === tab));
      const box = $('#admin-body');
      const removed = load(K.removed, []);
      if (tab === 'listings') {
        const list = await allListings({ includeHidden: true });
        const counts = { live: list.filter((l) => l.status === 'live' && !removed.includes(l.id)).length, scraped: list.filter((l) => l.source === 'scraped').length, rejected: list.filter((l) => l.status === 'rejected').length };
        box.innerHTML = `<p class="ep-muted">${counts.live} live · ${counts.scraped} from the scraper · ${counts.rejected} rejected by the automatic check. Nothing waits for us: the check decides, we only take things down.</p>
          <div class="ep-table-wrap"><table class="ep-table"><thead><tr><th>Listing</th><th>Type</th><th>Source</th><th>Status</th><th></th></tr></thead><tbody>
          ${list.map((l) => { const gone = removed.includes(l.id); return `<tr><td><a href="listing.html?id=${encodeURIComponent(l.id)}">${esc(l.title || 'Untitled')}</a></td><td>${TYPES[l.type]?.label || ''}</td><td>${esc(l.source)}</td>
            <td><span class="ep-status ep-status-${gone ? 'removed' : l.status}">${gone ? 'Taken down' : l.status === 'live' ? 'Live' : 'Rejected'}</span></td>
            <td>${l.status === 'live' ? `<button type="button" class="ep-link" data-rm="${esc(l.id)}">${gone ? 'Restore' : 'Take down'}</button>` : ''}</td></tr>`; }).join('')}
          </tbody></table></div>`;
      } else if (tab === 'scraper') {
        box.innerHTML = `<p>The scraper bot dumps what it finds as JSON. Paste it here (or pick the file). Every item goes through the same automatic check as operators' listings: passes go live, failures are listed.</p>
          <label class="ep-field"><span>Scraper JSON</span><textarea id="sj" rows="9" placeholder='[{"type":"event","category":"Music","title":"…","description":"…","date":"2026-12-20T18:00:00Z","location":{"name":"…","lat":-1.95,"lng":30.06},"image":"images/rwanda-events.jpg","sourceName":"…","sourceUrl":"https://…"}]'></textarea></label>
          <div class="ep-row-btns"><input type="file" id="sf" accept=".json,application/json"><button type="button" class="ep-btn ep-btn-gold" id="simport">Check and import</button></div>
          <div id="sres"></div>`;
        $('#sf').addEventListener('change', async (e) => { const fl = e.target.files[0]; if (fl) $('#sj').value = await fl.text(); });
        $('#simport').addEventListener('click', () => {
          let items;
          try { items = JSON.parse($('#sj').value); if (!Array.isArray(items)) items = items.listings || [items]; } catch { $('#sres').innerHTML = '<p class="ep-err">That isn\'t valid JSON.</p>'; return; }
          const rows = items.map((it) => {
            const l = { ...it, id: uid('s'), source: 'scraped', operator: null, demo: false, createdAt: new Date().toISOString(), price: it.price ?? null };
            const r = checkListing(l); l.status = r.pass ? 'live' : 'rejected'; l.lastFixes = r.pass ? null : r.fixes; saveListing(l);
            return `<li><strong>${esc(l.title || 'Untitled')}</strong>: ${r.pass ? 'live' : 'rejected (' + esc(r.fixes.join(' ')) + ')'}</li>`;
          });
          $('#sres').innerHTML = `<ul class="ep-list">${rows.join('')}</ul>`;
        });
      } else {
        const ops = users().filter((x) => x.operator);
        box.innerHTML = ops.length ? `<ul class="ep-list">${ops.map((x) => `<li><strong>${esc(x.operator.business)}</strong><span class="ep-muted">${esc(x.name)} · ${x.operator.kinds.map((k) => TYPES[k].plural).join(', ')}${x.operator.whatsapp ? ' · WhatsApp' : ''}${x.operator.merchantCode ? ' · MoMo' : ''}</span></li>`).join('')}</ul>`
          : '<p class="ep-muted">No operators in this browser yet.</p>';
      }
    }
    tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) { tab = b.dataset.a; render(); } });
    $('#admin-body').addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      const r = load(K.removed, []); const i = r.indexOf(b.dataset.rm);
      if (i >= 0) r.splice(i, 1); else r.push(b.dataset.rm);
      save(K.removed, r); render();
    });
    render();
  }

  /* ── Boot ──────────────────────────────────────────────────────────────── */
  const PAGES = { home: pageHome, listing: pageListing, map: pageMap, login: pageLogin, account: pageAccount, operator: pageOperator, post: pagePost, admin: pageAdmin, privacy: () => chrome('') };
  const run = PAGES[document.body.dataset.page];
  if (run) run();
})();
