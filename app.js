'use strict';
// Stop times are stored as minutes after takeoff. Takeoff is always Dec 24, 10:00 UTC, as on the official site.
const ROUTE_FILE = 'https://firebasestorage.googleapis.com/v0/b/santa-api.appspot.com/o/route-2026-v2%2Fsanta_en.json';
const MIN = 60000;
const START = Date.UTC(new Date().getUTCFullYear(), 11, 24, 10);
const $ = id => document.getElementById(id);

let stops = [], land = null;
let picked = null;             // {name, lat, lng, stop, km}; km is null when the place is itself a stop
let options = [], active = -1; // search dropdown
let lang = DEFAULT_LANG, names = {};
let path = null;               // route line between Santa and the picked place

/* ---------- Language ---------- */
const T = (key, vars = {}) => LANGS[lang][key].replace(/\{(\w+)\}/g, (_, k) => vars[k]);
const readStore = () => { try { return localStorage.lang; } catch { return null; } };

let langTurn = 0;
async function setLang(next) {
  const turn = ++langTurn;
  let loaded = {};
  if (next !== 'en') {
    try { loaded = await loadJson(`data/names/${next}.json`); } catch (e) { console.warn(e); } // falls back to English names
  }
  if (turn !== langTurn) return;
  lang = next;
  names = loaded;
  document.documentElement.lang = lang;
  document.title = $('title').textContent = T('title');
  document.querySelector('meta[name=description]').content = T('desc');
  $('q').placeholder = T('hint');
  $('q').setAttribute('aria-label', T('input'));
  $('list').setAttribute('aria-label', T('results'));
  $('lang').value = lang;
  $('copy').querySelector('span').textContent = T('copy');
  $('copy').classList.remove('done');
  $('share').querySelector('span').textContent = T('share');
  const link = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text });
  $('credit').replaceChildren(...LANGS[lang].credit.split(/(\{\w\})/).map(x =>
    x === '{g}' ? link('https://santatracker.google.com/', 'Google Santa Tracker')
    : x === '{o}' ? link('https://www.openstreetmap.org/copyright', 'OpenStreetMap') : x));
  nameStops();
  asked++;
  show([]);
  if (picked) { pick(picked); $('q').value = picked.name; }
  tick();
}

/* ---------- Route ---------- */
const loadJson = async f => { const r = await fetch(f); if (!r.ok) throw new Error(`${f} ${r.status}`); return r.json(); };
const norm = s => s.toLowerCase().replace(/臺/g, '台').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').normalize('NFC').trim();

function setStops(rows) {
  stops = rows.map(([id, enName, enRegion, arr, dep, tz, lat, lng]) =>
    ({ id, enName, enRegion, arr: START + arr * MIN, dep: START + dep * MIN, tz, lat, lng }));
  nameStops();
}
// Stops are searchable in the current language and in English.
function nameStops() {
  for (const s of stops) {
    [s.name, s.region] = names[s.id] || [s.enName, s.enRegion];
    s.names = [norm(s.name), norm(s.enName)];
    s.regions = [norm(s.region), norm(s.enRegion)];
  }
}

// Only the file's version (under 1 KB) is checked. The full file is downloaded only if Google has changed it.
async function refreshRoute(generation) {
  const meta = await loadJson(ROUTE_FILE);
  if (!meta.generation || meta.generation === generation) return;
  const all = (await loadJson(ROUTE_FILE + '?alt=media')).destinations;
  const t0 = all[0].departure, end = all.at(-1).arrival, k = 1500 / (end - t0); // the trip always lasts 25 hours
  const rows = all.map(d => [d.id, d.city, d.region, (d.arrival - t0) * k, (Math.min(d.departure, end) - t0) * k,
    d.details.timezone / 60, d.location.lat, d.location.lng]);
  if (rows.length < 3 || rows.some(r => r.slice(3).some(v => !Number.isFinite(v)))) return;
  setStops(rows);
  if (picked) pick(picked);
  tick();
}

function indexAt(t) {
  let i = 0;
  while (i < stops.length - 1 && stops[i + 1].arr <= t) i++;
  return i;
}
const wrap = d => ((d + 540) % 360 + 360) % 360 - 180;
// Points along the shortest way over the globe, like the official tracker.
function along(a, b, f) {
  const r = Math.PI / 180, vec = p => [Math.cos(p.lat * r) * Math.cos(p.lng * r), Math.cos(p.lat * r) * Math.sin(p.lng * r), Math.sin(p.lat * r)];
  const u = vec(a), v = vec(b), w = distance(a, b) / 6371;
  if (w < 1e-6) return { lat: a.lat, lng: a.lng };
  const p = Math.sin((1 - f) * w), q = Math.sin(f * w), [x, y, z] = u.map((c, i) => c * p + v[i] * q);
  return { lat: Math.atan2(z, Math.hypot(x, y)) / r, lng: Math.atan2(y, x) / r };
}
function santaAt(t) {
  const i = indexAt(t), a = stops[i], b = stops[i + 1];
  return !b || t <= a.dep ? a : along(a, b, (t - a.dep) / (b.arr - a.dep));
}
// The real route: from Santa through every stop on the way to the picked one, or back to it if he has already been there.
// Longitudes run on past ±180 so the line never jumps across the map.
function findPath(t) {
  if (!picked) return null;
  const i = indexAt(t), j = stops.indexOf(picked.stop), passed = j <= i;
  const nodes = [santaAt(t), ...(passed ? stops.slice(j, i + 1).reverse() : stops.slice(i + 1, j + 1))];
  let lng = nodes[0].lng;
  const line = [[lng, my(nodes[0].lat)]];
  const go = (a, b, out) => {
    const n = Math.max(1, Math.ceil(distance(a, b) / 300));
    for (let k = 1; k <= n; k++) {
      const p = k < n ? along(a, b, k / n) : b;
      lng += wrap(p.lng - lng);
      out.push([lng, my(p.lat)]);
    }
  };
  nodes.slice(1).forEach((p, k) => go(nodes[k], p, line));
  const tail = [line.at(-1)]; // from the nearest stop to a place that is not a stop
  if (picked.km !== null) go(picked.stop, picked, tail);
  const all = [...line, ...tail], xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  return { line, tail, passed, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}
function distance(a, b) {
  const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function nearest(p) {
  return stops.slice(1, -1).reduce((best, s) => {
    const km = distance(p, s);
    return km < best.km ? { stop: s, km } : best;
  }, { km: Infinity });
}

/* ---------- Text ---------- */
const clock = (t, timeZone) => new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone }).format(t);
const there = s => clock(s.arr + s.tz * MIN, 'UTC');
const full = s => T('full', { c: s.name, r: s.region });
const unit = (n, u) => new Intl.NumberFormat(lang, { style: 'unit', unit: u, unitDisplay: 'short', maximumFractionDigits: 0 }).format(n);
function remain(ms) {
  const s = Math.ceil(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  return [d && unit(d, 'day'), (d || h) && unit(h, 'hour'), unit(m, 'minute'), !d && unit(s % 60, 'second')].filter(Boolean).join(' ');
}

function pick(p) {
  const near = nearest(p), s = near.stop, isStop = near.km < 5;
  picked = { name: isStop ? s.name : p.name, lat: p.lat, lng: p.lng, stop: s, km: isStop ? null : near.km };
  const notes = [];
  $('place').textContent = isStop ? full(s) : picked.name;
  $('eta').textContent = clock(s.arr);
  if (!isStop) notes.push(T('near', { s: full(s), km: unit(near.km, 'kilometer') }));
  if (there(s) !== clock(s.arr)) notes.push(T('local', { t: there(s) }));
  $('note').textContent = notes.join(' ');
  $('card').hidden = false;
  $('copy').classList.remove('done');
  $('copy').querySelector('span').textContent = T('copy');
  history.replaceState(null, '', shareUrl());
  tick();
  aim();
}

function tick() {
  if (!stops.length) return;
  const t = Date.now(), i = indexAt(t), a = stops[i], b = stops[i + 1];
  $('now').textContent = t < START ? T('pole', { t: clock(START) })
    : !b ? T('home')
    : t < a.dep ? T('at', { s: full(a) })
    : T('next', { s: full(b) });
  if (picked) {
    const s = picked.stop;
    $('left').textContent = t < s.arr ? T('left', { t: remain(s.arr - t) }) : t < s.dep ? T('here') : T('passed');
  }
  path = findPath(t);
  if (!moving) draw();
}

/* ---------- Sharing ---------- */
// ?to=taipei for a stop, ?to=<name>&at=<lat>,<lng> for any other place. A bare ?to=<name> also works.
function shareUrl() {
  const at = [picked.lat, picked.lng].map(v => +v.toFixed(4));
  const q = picked.km === null ? `to=${encodeURIComponent(picked.stop.id)}` : `to=${encodeURIComponent(picked.name)}&at=${at}`;
  return `${location.origin}${location.pathname}?${q}${lang === DEFAULT_LANG ? '' : `&lang=${lang}`}`;
}
let copyTimer = 0;
$('copy').addEventListener('click', async () => {
  const url = shareUrl(), label = $('copy').querySelector('span');
  try { await navigator.clipboard.writeText(url); }
  catch { prompt(T('copy'), url); return; }
  label.textContent = T('copied');
  $('copy').classList.add('done');
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { label.textContent = T('copy'); $('copy').classList.remove('done'); }, 2500);
});
$('share').hidden = !navigator.share;
$('share').addEventListener('click', () => {
  navigator.share({ title: T('title'), text: `${T('title')} ${$('place').textContent}`, url: shareUrl() }).catch(() => { /* closed by the user */ });
});
async function openLink(params) {
  const to = (params.get('to') || '').trim().slice(0, 200), [lat, lng] = (params.get('at') || '').split(',').map(parseFloat);
  if (!to) return;
  const inner = stops.slice(1, -1);
  const place = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { name: to, lat, lng }
    : inner.find(s => s.id === to.toLowerCase()) || inner.find(s => s.names.includes(norm(to)));
  $('q').value = to;
  if (place) { pick(place); $('q').value = picked.name; }
  else if (await lookup(to)) choose(0);
}

/* ---------- Search ---------- */
function show(items, message) {
  options = items;
  active = items.length ? 0 : -1;
  const list = $('list');
  list.replaceChildren(...items.map((o, i) => {
    const li = document.createElement('li');
    li.id = 'o' + i;
    li.setAttribute('role', 'option');
    li.append(o.label);
    if (o.sub) li.append(Object.assign(document.createElement('small'), { textContent: o.sub }));
    li.addEventListener('pointerdown', e => e.preventDefault());
    li.addEventListener('click', () => choose(i));
    return li;
  }));
  if (message) list.append(Object.assign(document.createElement('li'), { className: 'msg', textContent: message }));
  list.hidden = !list.children.length;
  $('q').setAttribute('aria-expanded', String(!list.hidden));
  highlight();
}
function highlight() {
  options.forEach((_, i) => $('o' + i).setAttribute('aria-selected', String(i === active)));
  if (active < 0) return $('q').removeAttribute('aria-activedescendant');
  $('q').setAttribute('aria-activedescendant', 'o' + active);
  $('o' + active).scrollIntoView({ block: 'nearest' });
}
function choose(i) {
  const o = options[i];
  if (!o) return;
  if (o.lookup) return lookup(o.lookup);
  show([]);
  $('q').value = o.place.name;
  $('q').blur();
  pick(o.place);
}
function suggest() {
  const raw = $('q').value.trim(), q = norm(raw);
  if (!q) return show([]);
  const rank = s => s.names.some(n => n === q) ? 0 : s.names.some(n => n.startsWith(q)) ? 1
    : s.names.some(n => n.includes(q)) ? 2 : s.regions.some(n => n.includes(q)) ? 3 : 9;
  const hits = stops.slice(1, -1).map(s => ({ s, r: rank(s) })).filter(x => x.r < 9).sort((a, b) => a.r - b.r || a.s.arr - b.s.arr)
    .slice(0, 30).map(({ s }) => ({ label: s.name, sub: `${s.region} · ${clock(s.arr)}`, place: s }));
  show([...hits, { label: T('other', { q: raw }), lookup: raw }]);
}
// Nominatim does not allow search-as-you-type: query only on Enter or click, and cache the answers.
const cache = new Map();
let asked = 0;
// Resolves to true when the results are on screen.
async function lookup(q) {
  const id = ++asked;
  show([], T('searching'));
  const key = lang + ' ' + q;
  try {
    if (!cache.has(key)) {
      const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, format: 'jsonv2', limit: 5, 'accept-language': lang }));
      if (!r.ok) throw new Error(r.status);
      cache.set(key, await r.json());
    }
    if (id !== asked) return false;
    const found = cache.get(key).map(p => ({ label: p.name || q, sub: p.display_name, place: { name: p.name || q, lat: +p.lat, lng: +p.lon } }));
    show(found, found.length ? '' : T('none', { q }));
    return found.length > 0;
  } catch {
    if (id === asked) show([], T('offline'));
  }
}
$('lang').append(...Object.entries(LANGS).map(([value, l]) => Object.assign(document.createElement('option'), { value, textContent: l.label, lang: value })));
$('lang').addEventListener('change', e => {
  try { localStorage.lang = e.target.value; } catch { /* private mode */ }
  setLang(e.target.value);
});
$('q').addEventListener('input', () => { asked++; suggest(); });
$('q').addEventListener('focus', () => { $('q').select(); });
$('q').addEventListener('blur', () => { asked++; show([]); });
$('q').addEventListener('keydown', e => {
  if (e.isComposing) return;
  if (e.key === 'Escape') { asked++; show([]); }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) {
    e.preventDefault();
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    highlight();
  }
});
$('form').addEventListener('submit', e => {
  e.preventDefault();
  if (!options.length) suggest();
  if (options.length) choose(active);
});

/* ---------- Map (Miller projection, in degrees) ---------- */
const canvas = $('map'), ctx = canvas.getContext('2d');
const my = lat => -1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * Math.PI / 180)) * 180 / Math.PI;
let W = 0, H = 0, view = null, moving = 0;

function setLand(rings) {
  land = new Path2D();
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) land[i ? 'lineTo' : 'moveTo'](r[i] / 10, my(r[i + 1] / 10));
    land.closePath();
  }
}
// Fits Santa and the picked place in the free space between the card and the footer.
function target() {
  const s = santaAt(Date.now()), base = Math.max(W / 170, 4.5), box = document.querySelector('main').getBoundingClientRect();
  const beside = matchMedia('(min-width: 900px)').matches; // same breakpoint as style.css
  const left = beside ? box.right : 0, bottom = beside ? H : $('foot').getBoundingClientRect().top;
  const top = beside ? 0 : Math.min(box.bottom, bottom - 130);
  const v = { x: s.lng, y: my(s.lat), k: base, cx: (left + W) / 2, cy: (top + bottom) / 2 };
  if (path) {
    v.x = (path.x0 + path.x1) / 2;
    v.y = (path.y0 + path.y1) / 2;
    v.k = Math.min(base, (W - left - 80) / Math.max(path.x1 - path.x0, 1e-6), (bottom - top - (beside ? 90 : 60)) / Math.max(path.y1 - path.y0, 1e-6));
  }
  return v;
}
function aim() {
  if (!stops.length || !W) return;
  cancelAnimationFrame(moving);
  moving = 0;
  const from = view, to = target(), t0 = performance.now();
  if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) { view = to; return draw(); }
  const dx = wrap(to.x - from.x);
  const step = t => {
    const p = Math.min(1, Math.max(0, (t - t0) / 700)), e = 1 - (1 - p) ** 3, mix = key => from[key] + (to[key] - from[key]) * e;
    view = { x: from.x + dx * e, y: mix('y'), k: mix('k'), cx: mix('cx'), cy: mix('cy') };
    moving = p < 1 ? requestAnimationFrame(step) : 0;
    draw();
  };
  moving = requestAnimationFrame(step);
}
function draw() {
  if (!view) return;
  const dpr = devicePixelRatio || 1, { x, y, k, cx, cy } = view, now = Date.now(), s = santaAt(now);
  const py = lat => cy + (my(lat) - y) * k;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (land) {
    ctx.fillStyle = '#bd3440';
    const span = Math.ceil(W / k / 360 + 2);
    for (let n = -span; n <= span; n++) {
      const ox = cx + (n * 360 - x) * k;
      if (ox + 400 * k < 0 || ox - 400 * k > W) continue; // land crossing 180° extends past ±180
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * (cy - y * k));
      ctx.fill(land, 'evenodd');
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (py(-90) < H) ctx.fillRect(0, py(-90) - 1, W, H); // Antarctica runs off the bottom
  }
  const i = indexAt(now), size = Math.min(2.4, Math.max(1, k * 0.5)), lap = 360 * k;
  stops.forEach((p, n) => {
    ctx.fillStyle = n <= i ? '#fff' : '#ee8f97';
    // Repeat the dots when the map is zoomed out far enough to repeat.
    for (let dx = (((p.lng - x) * k + cx) % lap + lap) % lap; dx < W; dx += lap) {
      ctx.beginPath();
      ctx.arc(dx, py(p.lat), n <= i ? size : size * 0.8, 0, 7);
      ctx.fill();
    }
  });
  let sx = cx + wrap(s.lng - x) * k;
  if (path) {
    const shift = Math.round((x - (path.x0 + path.x1) / 2) / 360) * 360;
    const at = ([lng, v]) => [cx + (lng + shift - x) * k, cy + (v - y) * k];
    const trace = pts => { ctx.beginPath(); pts.forEach((p, n) => ctx[n ? 'lineTo' : 'moveTo'](...at(p))); ctx.stroke(); };
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = path.passed ? '#ffffff80' : '#fff';
    ctx.lineWidth = Math.min(2.5, Math.max(1.5, k * 0.5));
    trace(path.line);
    if (path.tail.length > 1) {
      ctx.lineWidth = 2;
      ctx.setLineDash([1, 6]);
      trace(path.tail);
      ctx.setLineDash([]);
    }
    badge('wrapped-gift', ...at(path.tail.at(-1)), 15);
    [sx] = at(path.line[0]);
  }
  badge('santa-hat', sx, py(s.lat), 23);
}
const icons = {};
for (const name of ['santa-hat', 'wrapped-gift']) {
  icons[name] = Object.assign(new Image(), { src: `icons/${name}.svg`, onload: () => draw() });
}
function badge(name, x, y, r) {
  const img = icons[name], w = r * 1.5;
  ctx.fillStyle = '#c9e8fa';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = r / 7;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  if (img.complete && img.naturalWidth) ctx.drawImage(img, x - w / 2, y - w / 2, w, w);
}
function resize() {
  const dpr = devicePixelRatio || 1;
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  if (stops.length) { cancelAnimationFrame(moving); moving = 0; view = target(); draw(); }
}
addEventListener('resize', resize);

/* ---------- Start ---------- */
(async () => {
  const params = new URLSearchParams(location.search);
  // The visitor's own choice wins over the language in a shared link.
  const ready = setLang([readStore(), params.get('lang')].find(l => Object.hasOwn(LANGS, l || '')) || DEFAULT_LANG);
  loadJson('data/land.json').then(r => { setLand(r); draw(); }).catch(console.warn);
  let route;
  try { [route] = await Promise.all([loadJson('data/route.json'), ready]); }
  catch { $('now').textContent = T('failed'); return; }
  setStops(route.stops);
  tick();
  resize();
  openLink(params);
  setInterval(tick, 1000);
  setInterval(() => { if (!moving && document.visibilityState === 'visible') aim(); }, MIN);
  refreshRoute(route.generation).catch(console.warn);
})();
