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
function santaAt(t) {
  const i = indexAt(t), a = stops[i], b = stops[i + 1];
  if (!b || t <= a.dep) return a;
  const f = (t - a.dep) / (b.arr - a.dep);
  return { lat: a.lat + (b.lat - a.lat) * f, lng: wrap(a.lng + wrap(b.lng - a.lng) * f) };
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
  history.replaceState(null, '', '#' + [encodeURIComponent(picked.name), p.lat, p.lng].join(','));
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
  if (!moving) draw();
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
    if (id !== asked) return;
    const found = cache.get(key).map(p => ({ label: p.name || q, sub: p.display_name, place: { name: p.name || q, lat: +p.lat, lng: +p.lon } }));
    show(found, found.length ? '' : T('none', { q }));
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
  const s = santaAt(Date.now()), base = Math.max(W / 170, 4.5), bottom = $('foot').getBoundingClientRect().top;
  const top = Math.min($('now').getBoundingClientRect().bottom, bottom - 130);
  const v = { x: s.lng, y: my(s.lat), k: base, cy: (top + bottom) / 2 };
  if (picked) {
    const dx = wrap(picked.lng - s.lng), dy = my(picked.lat) - v.y;
    v.x += dx / 2;
    v.y += dy / 2;
    v.k = Math.min(base, (W - 110) / Math.abs(dx || 1e-6), (bottom - top - 70) / Math.abs(dy || 1e-6));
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
    view = { x: from.x + dx * e, y: mix('y'), k: mix('k'), cy: mix('cy') };
    moving = p < 1 ? requestAnimationFrame(step) : 0;
    draw();
  };
  moving = requestAnimationFrame(step);
}
function draw() {
  if (!view) return;
  const dpr = devicePixelRatio || 1, { x, y, k, cy } = view, now = Date.now(), s = santaAt(now);
  const px = lng => W / 2 + wrap(lng - x) * k, py = lat => cy + (my(lat) - y) * k;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (land) {
    ctx.fillStyle = '#bd3440';
    const span = Math.ceil(W / 2 / k / 360 + 2);
    for (let n = -span; n <= span; n++) {
      const ox = W / 2 + (n * 360 - x) * k;
      if (ox + 400 * k < 0 || ox - 400 * k > W) continue; // land crossing 180° extends past ±180
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * (cy - y * k));
      ctx.fill(land, 'evenodd');
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const i = indexAt(now);
  stops.forEach((p, n) => {
    ctx.fillStyle = n <= i ? '#fff' : '#ee8f97';
    ctx.beginPath();
    ctx.arc(px(p.lng), py(p.lat), n <= i ? 2.4 : 1.8, 0, 7);
    ctx.fill();
  });
  const sx = px(s.lng), sy = py(s.lat);
  if (picked) {
    const tx = sx + wrap(picked.lng - s.lng) * k, ty = py(picked.lat);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.setLineDash([2, 7]);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#a3121f';
    ctx.beginPath(); ctx.arc(tx, ty, 7, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.translate(sx, sy);
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 19, 0, 7); ctx.fill();
  ctx.scale(1.25, 1.25);
  ctx.fillStyle = '#d3202f'; ctx.fill(new Path2D('M-8 4C-7-5-1-10 8-6L6-1 7 4Z'));
  ctx.fillStyle = '#2a0d10'; ctx.fill(new Path2D('M-8 3H7a2.5 2.5 0 0 1 0 5H-8a2.5 2.5 0 0 1 0-5ZM12-5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'));
}
function resize() {
  const dpr = devicePixelRatio || 1;
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  if (stops.length) { cancelAnimationFrame(moving); moving = 0; view = target(); draw(); }
}
addEventListener('resize', resize);

/* ---------- Start ---------- */
function fromHash() {
  const [name, lat, lng] = location.hash.slice(1).split(',');
  if (!name || !lat || !lng || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return;
  try { return { name: decodeURIComponent(name), lat: +lat, lng: +lng }; } catch { /* malformed link */ }
}
(async () => {
  const saved = readStore();
  const ready = setLang(Object.hasOwn(LANGS, saved || '') ? saved : DEFAULT_LANG);
  loadJson('data/land.json').then(r => { setLand(r); draw(); }).catch(console.warn);
  let route;
  try { [route] = await Promise.all([loadJson('data/route.json'), ready]); }
  catch { $('now').textContent = T('failed'); return; }
  setStops(route.stops);
  tick();
  resize();
  const p = fromHash();
  if (p) { pick(p); $('q').value = picked.name; }
  setInterval(tick, 1000);
  setInterval(() => { if (!moving && document.visibilityState === 'visible') aim(); }, MIN);
  refreshRoute(route.generation).catch(console.warn);
})();
