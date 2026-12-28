'use strict';
/* Quick-commerce availability, one month at a time.
   Data: data.json (built from the tracker's daily reports). One record per store x SKU x platform ("pair"),
   with a status per day: 0 not checked, 1 in stock, 2 out of stock, 3 not listed. */

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtInt = n => Math.round(n).toLocaleString('en-IN');
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '—';
let MONTH = 'Dec', MNAME = 'December', YEAR = 2026, LASTDAY = 31, OFF = 0;
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];   // (day + OFF) % 7 === 0 is a Monday
const PCOL = ['#c98a00', '#7b3fb3', '#e0661f', '#5a8f29', '#1f6fd0', '#0d8f8f', '#666b73'];

let D, P, T = {};
const S = {
  tab: 'all', sub: { all: 'summary', plat: 'cover' },
  f: { state: '', city: '', cat: '', sku: '' }, th: 0.8,
  per: { mode: 'day', day: null, week: null, from: null, to: null },
  cmp: { mode: 'prev', from: null, to: null },
  sorts: {}, q: {}, chg: { dim: 'city', show: 'all' }, cov: 'city',
  map: { level: 'dist', sel: null, vb: null }, pick: { place: null, sku: null, term: null }, rangeClick: 0
};
const TABLES = {};
const cache = { agg: new Map(), mask: new Map() };

/* ---------- load ---------- */
const b64 = u => btoa(String.fromCharCode(...u));
const unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }, del(k) { try { localStorage.removeItem(k); } catch (e) { } } };
let LIST = null, KEYS = null, MID = null;
async function deriveKeys(password) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = Uint8Array.from(LIST.salt.match(/../g).map(h => parseInt(h, 16)));
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: LIST.iter }, base, 512));
}
async function openMonth(mid, keys) {
  const r = await fetch('m/' + mid + '.enc?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('no data file for ' + mid);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length < 67 || buf[0] !== 84 || buf[1] !== 81 || buf[2] !== 49) throw new Error('unexpected data file');
  const body = buf.subarray(0, buf.length - 32), tag = buf.subarray(buf.length - 32);
  const mac = await crypto.subtle.importKey('raw', keys.subarray(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('HMAC', mac, tag, body)) { const e = new Error('wrong password'); e.badKey = true; throw e; }
  const aes = await crypto.subtle.importKey('raw', keys.subarray(0, 32), 'AES-CTR', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-CTR', counter: buf.subarray(19, 35), length: 32 }, aes, buf.subarray(35, buf.length - 32));
  return await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
function showLock(msg) {
  $('lock').style.display = ''; $('pcard').style.display = 'none'; $('app').style.display = 'none';
  $('lockMsg').textContent = msg || ''; $('lockBtn').disabled = false; $('lockPw').focus();
}
async function unlock(keys, mid, typed) {
  $('loadedTxt').textContent = 'Loading…';
  const d = await openMonth(mid, keys);
  KEYS = keys; MID = mid; D = d;
  store.set('tq_key', b64(keys));
  if (typed) store.set('tq_at', String(Date.now()));
  $('lock').style.display = 'none'; $('pcard').style.display = '';
  start();
}
async function boot() {
  try {
    LIST = await (await fetch('months.json?t=' + Date.now(), { cache: 'no-store' })).json();
  } catch (e) { $('lock').style.display = ''; $('lockMsg').textContent = 'Could not load the report (' + e.message + ').'; $('lockBtn').disabled = true; return; }
  const want = new URLSearchParams(location.search).get('m');
  const mid = LIST.months.includes(want) ? want : LIST.months[LIST.months.length - 1];
  $('lockForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const pw = $('lockPw').value; if (!pw) return;
    $('lockBtn').disabled = true; $('lockMsg').textContent = 'Checking…';
    try { await unlock(await deriveKeys(pw), mid, true); $('lockPw').value = ''; }
    catch (e) { showLock(e.badKey ? 'That password is not right.' : 'Could not open the report (' + e.message + ').'); }
  });
  const saved = store.get('tq_key');
  const age = Date.now() - Number(store.get('tq_at') || 0);
  if (saved && !(age >= 0 && age < 7 * 864e5)) {
    store.del('tq_key'); store.del('tq_at');
    showLock('Please type the password again. It is asked once a week.'); return;
  }
  if (saved) {
    try { await unlock(unb64(saved), mid); return; }
    catch (e) { if (e.badKey) store.del('tq_key'); else { showLock('Could not open the report (' + e.message + ').'); return; } }
  }
  showLock('');
}
let STARTED = false;
function start() {
  const m = D.meta || { year: 2026, month: 12, name: 'December', mon: 'Dec', last: 31, off: 0 };
  MONTH = m.mon; MNAME = m.name; YEAR = m.year; LASTDAY = m.last; OFF = m.off;
  document.title = 'Quick-Commerce Availability · ' + MNAME + ' ' + YEAR;
  $('subline').textContent = MNAME + ' ' + YEAR + ($('subline').dataset.rest || '');
  const sel = $('monthSel');
  if (sel) {
    sel.innerHTML = LIST.months.slice().reverse().map(x => `<option value="${x}"${x === MID ? ' selected' : ''}>${new Date(x + '-01T00:00:00').toLocaleString('en-GB', { month: 'long', year: 'numeric' })}</option>`).join('');
    sel.parentElement.style.display = LIST.months.length > 1 ? '' : 'none';
    sel.onchange = () => { location.search = '?m=' + sel.value; };
  }
  if (m.built) $('builtTxt').textContent = 'Updated ' + m.built + ' IST';
  init();
}
boot();

function init() {
  P = D.P;
  T.pl = Uint8Array.from(D.pl); T.sk = Uint16Array.from(D.sk); T.ci = Uint16Array.from(D.ci);
  T.pi = Uint16Array.from(D.pi); T.ar = Uint16Array.from(D.ar); T.so = Uint16Array.from(D.so);
  T.cat = D.skucat; T.cats = [...new Set(D.skucat)].sort();
  T.catOf = Uint8Array.from(D.sk.map(k => T.cats.indexOf(D.skucat[k])));
  T.states = [...new Set(D.citystate)].sort();
  T.stOf = Uint8Array.from(D.ci.map(c => T.states.indexOf(D.citystate[c])));
  const bp = Float32Array.from(D.bp.map(v => v == null ? NaN : v)), bm = Float32Array.from(D.bm.map(v => v == null ? NaN : v));
  T.s = {}; T.px = {}; T.mx = {}; T.inv = {};
  for (const day of D.days) {
    const o = D.d[day], s = new Uint8Array(P), inv = new Int8Array(P);
    for (let i = 0; i < P; i++) { s[i] = o.s.charCodeAt(i) - 48; const c = o.v.charCodeAt(i); inv[i] = c === 45 ? -1 : (c <= 57 ? c - 48 : c - 87); }
    const px = bp.slice(), mx = bm.slice();
    for (let j = 0; j < o.px.length; j += 2) px[o.px[j]] = o.px[j + 1];
    for (let j = 0; j < o.mx.length; j += 2) mx[o.mx[j]] = o.mx[j + 1];
    T.s[day] = s; T.px[day] = px; T.mx[day] = mx; T.inv[day] = inv;
  }
  T.dayset = new Set(D.days);
  T.last = D.days[D.days.length - 1];
  S.per.day = T.last; S.per.week = weekStart(T.last); S.per.from = D.days[0]; S.per.to = T.last;
  S.cmp.from = D.days[0]; S.cmp.to = D.days[0];
  T.distOf = D.city.map(c => D.geo.cityDist[c] || null);
  fillFilters();
  $('app').style.display = '';
  if (!STARTED) { STARTED = true; bind(); }
  render();
}

/* ---------- periods ---------- */
const weekStart = d => d - ((d + OFF) % 7);
const dname = d => d + ' ' + MONTH;
const dlong = d => DOW[(d + OFF) % 7] + ' ' + d + ' ' + MONTH;
function weeks() {
  const out = [];
  for (let w = 0; w <= LASTDAY; w += 7) {
    const a = Math.max(1, w), b = Math.min(LASTDAY, w + 6), days = D.days.filter(d => d >= a && d <= b);
    if (days.length) out.push({ w, a, b, days });
  }
  return out;
}
const daysIn = (a, b) => D.days.filter(d => d >= Math.min(a, b) && d <= Math.max(a, b));
function curPeriod() {
  const p = S.per;
  if (p.mode === 'day') return { days: [p.day], label: dname(p.day), long: dlong(p.day) };
  if (p.mode === 'week') { const w = weeks().find(x => x.w === p.week) || weeks().slice(-1)[0]; return { days: w.days, label: w.a + '–' + w.b + ' ' + MONTH, long: 'Week ' + w.a + '–' + w.b + ' ' + MONTH, w }; }
  if (p.mode === 'month') return { days: D.days.slice(), label: MONTH + ' to date', long: '1–' + T.last + ' ' + MONTH };
  const a = Math.min(p.from, p.to), b = Math.max(p.from, p.to);
  return { days: daysIn(a, b), label: a === b ? dname(a) : a + '–' + b + ' ' + MONTH, long: a + '–' + b + ' ' + MONTH, a, b };
}
function cmpPeriod() {
  const c = S.cmp, p = S.per, cur = curPeriod();
  if (c.mode === 'none') return null;
  if (c.mode === 'custom') { const a = Math.min(c.from, c.to), b = Math.max(c.from, c.to), days = daysIn(a, b); return days.length ? { days, label: a === b ? dname(a) : a + '–' + b + ' ' + MONTH } : null; }
  if (p.mode === 'day') { const prev = D.days.filter(d => d < p.day).pop(); return prev ? { days: [prev], label: dname(prev) } : null; }
  if (p.mode === 'week') { const ws = weeks().filter(x => x.w < cur.w.w).pop(); return ws ? { days: ws.days, label: ws.a + '–' + ws.b + ' ' + MONTH } : null; }
  if (p.mode === 'month') { const f = D.days[0]; return { days: [f], label: dname(f) + ' (first day)' }; }
  const len = cur.b - cur.a + 1, b = cur.a - 1, a = b - len + 1;
  let days = daysIn(Math.max(1, a), b);
  if (!days.length) { const prev = D.days.filter(d => d < cur.a).slice(-cur.days.length); days = prev; }
  if (!days.length) return null;
  const lo = days[0], hi = days[days.length - 1];
  return { days, label: lo === hi ? dname(lo) : lo + '–' + hi + ' ' + MONTH };
}

/* ---------- aggregation ---------- */
function agg(days) {
  const key = days.join(',');
  if (cache.agg.has(key)) return cache.agg.get(key);
  const a = { in: new Uint16Array(P), tot: new Uint16Array(P), nl: new Uint16Array(P), ps: new Float32Array(P), ms: new Float32Array(P), pn: new Uint16Array(P), iv: new Float32Array(P), ivn: new Uint16Array(P), n: 0 };
  for (const d of days) {
    const s = T.s[d], px = T.px[d], mx = T.mx[d], inv = T.inv[d];
    for (let i = 0; i < P; i++) {
      const v = s[i]; if (!v) continue;
      a.tot[i]++; a.n++;
      if (v === 1) { a.in[i]++; const p = px[i], m = mx[i]; if (p === p && m === m && m > 0) { a.ps[i] += p; a.ms[i] += m; a.pn[i]++; } }
      else if (v === 3) a.nl[i]++;
      if (inv[i] >= 0) { a.iv[i] += inv[i]; a.ivn[i]++; }
    }
  }
  if (cache.agg.size > 40) cache.agg.clear();
  cache.agg.set(key, a);
  return a;
}
function mask(plat, f) {
  f = f || S.f;
  const key = [plat, f.state, f.city, f.cat, f.sku].join('|');
  if (cache.mask.has(key)) return cache.mask.get(key);
  const m = new Uint8Array(P), st = f.state ? T.states.indexOf(f.state) : -1, ci = f.city ? D.city.indexOf(f.city) : -1, ca = f.cat ? T.cats.indexOf(f.cat) : -1, sk = f.sku ? D.sku.indexOf(f.sku) : -1;
  for (let i = 0; i < P; i++) {
    if (plat >= 0 && T.pl[i] !== plat) continue;
    if (st >= 0 && T.stOf[i] !== st) continue;
    if (ci >= 0 && T.ci[i] !== ci) continue;
    if (ca >= 0 && T.catOf[i] !== ca) continue;
    if (sk >= 0 && T.sk[i] !== sk) continue;
    m[i] = 1;
  }
  if (cache.mask.size > 60) cache.mask.clear();
  cache.mask.set(key, m);
  return m;
}
function group(keyOf, a, m) {
  const G = new Map();
  if (!a) return G;
  for (let i = 0; i < P; i++) {
    if (!m[i] || !a.tot[i]) continue;
    const k = keyOf(i); if (k == null) continue;
    let g = G.get(k);
    if (!g) { g = { k, in: 0, tot: 0, nl: 0, ps: 0, ms: 0, pn: 0, iv: 0, ivn: 0, st: new Map(), sk: new Set(), ci: new Set(), pi: new Set(), ar: new Set(), pl: new Set() }; G.set(k, g); }
    g.in += a.in[i]; g.tot += a.tot[i]; g.nl += a.nl[i]; g.ps += a.ps[i]; g.ms += a.ms[i]; g.pn += a.pn[i]; g.iv += a.iv[i]; g.ivn += a.ivn[i];
    const so = T.so[i], e = g.st.get(so);
    if (e) { e[0] += a.in[i]; e[1] += a.tot[i]; } else g.st.set(so, [a.in[i], a.tot[i]]);
    g.sk.add(T.sk[i]); g.ci.add(T.ci[i]); g.pi.add(T.pi[i]); g.ar.add(T.ar[i]); g.pl.add(T.pl[i]);
  }
  for (const g of G.values()) {
    g.av = g.tot ? g.in / g.tot : null; g.stores = g.st.size; g.fullOut = 0; g.oosStores = 0;
    for (const e of g.st.values()) { if (!e[0]) g.fullOut++; if (e[0] < e[1]) g.oosStores++; }
    g.price = g.pn ? g.ps / g.pn : null; g.mrp = g.pn ? g.ms / g.pn : null; g.disc = g.pn && g.ms ? 100 * (1 - g.ps / g.ms) : null;
    g.inv = g.ivn ? g.iv / g.ivn : null;
  }
  return G;
}
const one = (a, m) => group(() => 0, a, m).get(0) || null;
const tabPlat = () => S.tab === 'all' ? -1 : S.tab;
const cls = av => av == null ? '' : av >= S.th ? 'good' : av >= 0.5 ? 'warn' : 'bad';
const statusOf = g => g.in === 0 ? ['All out of stock', 'b'] : g.av >= S.th ? ['Healthy', 'g'] : g.av >= 0.5 ? ['Patchy', 'w'] : ['Poor', 'b'];
function avCell(av, bar = true) {
  if (av == null) return '<span class="hint">—</span>';
  const c = cls(av);
  return `<div class="av"><b class="${c}">${(100 * av).toFixed(1)}%</b>${bar ? `<span class="rbar"><i style="width:${(100 * av).toFixed(1)}%;background:var(--${c})"></i></span>` : ''}</div>`;
}
const heat = av => av == null ? '<td class="hc na">—</td>' : `<td class="hc h-${cls(av)}">${(100 * av).toFixed(1)}%</td>`;
function delta(a, b) {
  if (a == null || b == null) return '';
  const d = 100 * (a - b);
  if (Math.abs(d) < 0.05) return '<span class="hint">no change</span>';
  return `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} pts</span>`;
}
const rupee = v => v == null ? '—' : '₹' + Math.round(v);
const pc1 = v => v == null ? '—' : (Math.round(v * 10) / 10) + '%';

/* ---------- generic sortable table ---------- */
function tableBox(id, def) { TABLES[id] = def; return `<div id="tb_${id}"></div>`; }
function drawTable(id) {
  const t = TABLES[id], box = $('tb_' + id); if (!t || !box) return;
  const so = S.sorts[id] || t.sort || { k: t.cols[0].k, d: 1 };
  const col = t.cols.find(c => c.k === so.k) || t.cols[0];
  const val = r => col.sort ? col.sort(r) : r[col.k];
  let rows = t.rows.slice();
  const q = (S.q[id] || '').trim().toLowerCase();
  if (q && t.text) rows = rows.filter(r => t.text(r).toLowerCase().includes(q));
  rows.sort((a, b) => { const x = val(a), y = val(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * so.d; });
  t.shown = rows;
  const lim = t.limit || 400;
  let h = '<div class="tw"><table><thead><tr>' + t.cols.map(c => `<th class="sortable ${c.num ? 'r' : ''} ${so.k === c.k ? (so.d > 0 ? 'sorted-a' : 'sorted-d') : ''}" data-tbl="${id}" data-k="${c.k}">${esc(c.h)}</th>`).join('') + '</tr></thead><tbody>';
  if (!rows.length) h += `<tr><td colspan="${t.cols.length}"><div class="empty"><b>Nothing to show</b>No listings match the period and filters.</div></td></tr>`;
  rows.slice(0, lim).forEach((r, i) => {
    h += `<tr class="${t.onRow ? 'click' : ''} ${t.sel && t.sel(r) ? 'sel' : ''}" data-tbl="${id}" data-i="${i}">` + t.cols.map(c => c.raw ? c.cell(r) : `<td class="${c.num ? 'n' : 'l'}">${c.cell ? c.cell(r) : esc(r[c.k])}</td>`).join('') + '</tr>';
  });
  h += '</tbody></table></div>';
  if (rows.length > lim) h += `<div class="note">Showing the first ${lim} of ${fmtInt(rows.length)} rows. Use the search box or Copy CSV for all of them.</div>`;
  box.innerHTML = h;
}
function csvOf(id) {
  const t = TABLES[id]; if (!t) return '';
  const cell = v => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const cols = t.cols.filter(c => !c.nocsv);
  return [cols.map(c => cell(c.h)).join(',')].concat((t.shown || t.rows).map(r => cols.map(c => cell(c.csv ? c.csv(r) : r[c.k])).join(','))).join('\n');
}
const toolbar = (id, title, desc, extra = '', search = false) => `<div class="toolbar"><div><h2>${title}</h2><p class="cd" style="margin:0">${desc}</p></div><div class="r">${extra}${search ? `<input type="search" placeholder="Search…" data-q="${id}" value="${esc(S.q[id] || '')}" aria-label="Search this table">` : ''}<button class="btn" data-copy="${id}">Copy CSV</button></div></div>`;
const seg = (name, opts, cur) => opts.map(([v, l]) => `<button class="vbtn sm ${v === cur ? 'on' : ''}" data-seg="${name}" data-v="${v}">${l}</button>`).join(' ');

/* ---------- filters and header ---------- */
function fillFilters() {
  const opt = (sel, all, list, cur) => { sel.innerHTML = `<option value="">${all}</option>` + list.map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join(''); };
  opt($('fState'), 'All states', T.states, S.f.state);
  opt($('fCity'), 'All cities', D.city.filter((c, i) => !S.f.state || D.citystate[i] === S.f.state), S.f.city);
  opt($('fCat'), 'All categories', T.cats, S.f.cat);
  opt($('fSku'), 'All SKUs', D.sku.filter((s, i) => !S.f.cat || D.skucat[i] === S.f.cat), S.f.sku);
}
function renderPeriod() {
  const cur = curPeriod(), cmp = cmpPeriod(), p = S.per;
  $('pMode').innerHTML = [['day', 'Day'], ['week', 'Week'], ['range', 'Range'], ['month', 'Whole month']].map(([v, l]) => `<button class="vbtn ${p.mode === v ? 'on' : ''}" data-pm="${v}">${l}</button>`).join('');
  const dayOpts = cur0 => Array.from({ length: LASTDAY }, (_, i) => i + 1).map(d => `<option value="${d}" ${T.dayset.has(d) ? '' : 'disabled'} ${d === cur0 ? 'selected' : ''}>${dlong(d)}${T.dayset.has(d) ? '' : ' · no data'}</option>`).join('');
  let h = '';
  if (p.mode === 'day') h = `<label for="selDay">Date</label><div class="row"><button class="btn" data-step="-1" aria-label="Previous day with data">‹</button><select id="selDay">${dayOpts(p.day)}</select><button class="btn" data-step="1" aria-label="Next day with data">›</button></div>`;
  else if (p.mode === 'week') h = `<label for="selWeek">Week (Mon–Sun)</label><select id="selWeek">${weeks().map(w => `<option value="${w.w}" ${w.w === cur.w.w ? 'selected' : ''}>${w.a}–${w.b} ${MONTH} · ${w.days.length} day${w.days.length > 1 ? 's' : ''} with data</option>`).join('')}</select>`;
  else if (p.mode === 'range') h = `<label for="selFrom">From – to</label><div class="row"><select id="selFrom">${dayOpts(p.from)}</select><span class="hint">to</span><select id="selTo">${dayOpts(p.to)}</select></div>`;
  else h = `<label>Period</label><div class="hint" style="padding:9px 0">${cur.days.length} days with data</div>`;
  $('pPick').innerHTML = h;
  $('cMode').innerHTML = [['prev', p.mode === 'month' ? 'First day' : 'Previous ' + (p.mode === 'range' ? 'period' : p.mode)], ['custom', 'Pick dates'], ['none', 'Nothing']].map(([v, l]) => `<button class="vbtn ${S.cmp.mode === v ? 'on' : ''}" data-cm="${v}">${l}</button>`).join('');
  $('cPick').innerHTML = S.cmp.mode === 'custom'
    ? `<label for="cFrom">Compare from – to</label><div class="row"><select id="cFrom">${dayOpts(S.cmp.from)}</select><span class="hint">to</span><select id="cTo">${dayOpts(S.cmp.to)}</select></div>`
    : `<label>Compared with</label><div class="hint" style="padding:9px 0">${cmp ? esc(cmp.label) : 'no earlier data'}</div>`;
  const inA = new Set(cur.days), inB = new Set(cmp ? cmp.days : []);
  let c = '';
  for (let d = 1; d <= LASTDAY; d++) {
    if (d > 1 && (d + OFF) % 7 === 0) c += '<span class="wk"></span>';
    const has = T.dayset.has(d);
    c += `<button class="${has ? '' : 'nodata'} ${inA.has(d) ? 'inA' : ''} ${inB.has(d) ? 'inB' : ''}" data-day="${d}" ${has ? '' : 'disabled'} title="${dlong(d)}${has ? '' : ' · no data'}" aria-label="${dlong(d)}${has ? '' : ', no data'}">${d}</button>`;
  }
  $('cal').innerHTML = c;
  const a = agg(cur.days);
  $('loadedTxt').innerHTML = `<b>Showing:</b> ${esc(cur.long)} · ${cur.days.length} day${cur.days.length > 1 ? 's' : ''} with data · ${fmtInt(a.n)} store × SKU checks &nbsp; <b>Compared with:</b> ${cmp ? esc(cmp.label) : 'nothing'} &nbsp; <b>Days with data:</b> ${D.days.length} of ${T.last} (dashed dates have none)`;
}
function renderTabs() {
  const cur = curPeriod(), a = agg(cur.days), f0 = { state: '', city: '', cat: '', sku: '' };
  const G = group(i => T.pl[i], a, mask(-1, f0));
  let h = `<button class="vbtn ${S.tab === 'all' ? 'on' : ''}" data-tab="all">All platforms</button>`;
  D.plat.forEach((p, i) => { const g = G.get(i); h += `<button class="vbtn ${S.tab === i ? 'on' : ''}" data-tab="${i}">${esc(p)}<span class="c">${g ? (100 * g.av).toFixed(1) + '%' : 'no data'}</span></button>`; });
  $('tabs').innerHTML = h;
}
function renderKpis() {
  const cur = curPeriod(), cmp = cmpPeriod(), pl = tabPlat(), m = mask(pl);
  const A = one(agg(cur.days), m), B = cmp ? one(agg(cmp.days), m) : null;
  const k = (t, v, s) => `<div class="kpi"><div class="k">${t}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  if (!A) { $('kpis').innerHTML = k('Availability', '—', 'No listings checked for this period and filter'); return; }
  const dv = B ? delta(A.av, B.av) + ' vs ' + esc(cmp.label) : cmp ? 'no data for ' + esc(cmp.label) : 'nothing to compare with';
  const ds = B ? (A.stores - B.stores === 0 ? 'same count as ' : (A.stores > B.stores ? '+' : '−') + Math.abs(A.stores - B.stores) + ' vs ') + esc(cmp.label) + ' · ' : '';
  let h = k(pl < 0 ? 'Overall availability' : 'Availability', `<span class="${cls(A.av)}">${(100 * A.av).toFixed(1)}%</span>`, `${dv}<br>${fmtInt(A.in)} of ${fmtInt(A.tot)} store × SKU checks in stock`);
  if (pl < 0) h += k('Platforms', A.pl.size, 'with Tops listed');
  h += k('Dark stores linked', fmtInt(A.stores), `${ds}<span class="${A.fullOut ? 'bad' : ''}">${fmtInt(A.fullOut)}</span> with every SKU out`);
  if (pl < 0) h += k('Cities', A.ci.size, fmtInt(A.pi.size) + ' pincodes');
  else {
    const all = one(agg(cur.days), mask(-1));
    h += k('Cities served', A.ci.size, (all ? all.ci.size - A.ci.size : 0) + ' served on other platforms only');
    h += k('Pincodes', fmtInt(A.pi.size), fmtInt(A.ar.size) + ' areas');
  }
  h += k(pl < 0 ? 'SKUs' : 'SKUs listed', A.sk.size, pl < 0 ? 'distinct product names' : 'of ' + D.sku.length + ' across all platforms');
  if (pl >= 0) h += k('Avg discount', pc1(A.disc), 'avg selling price ' + rupee(A.price));
  $('kpis').innerHTML = h;
}
function renderSubtabs() {
  const cmp = cmpPeriod(), cl = cmp ? 'Changes vs ' + cmp.label : 'Changes';
  const list = S.tab === 'all'
    ? [['summary', 'Platform summary'], ['changes', cl], ['trend', 'Day by day'], ['map', 'Map'], ['cities', 'Cities × platforms'], ['cats', 'Categories × platforms'], ['skus', 'SKUs × platforms']]
    : [['cover', 'Where you are & aren’t'], ['changes', cl], ['trend', 'Day by day'], ['map', 'Map'], ['cats', 'Categories'], ['skus', 'SKUs'], ['rank', 'Search ranking']];
  const key = S.tab === 'all' ? 'all' : 'plat';
  if (!list.some(x => x[0] === S.sub[key])) S.sub[key] = list[0][0];
  $('subtabs').innerHTML = list.map(([v, l]) => `<button class="vbtn ${S.sub[key] === v ? 'on' : ''}" data-sub="${v}">${esc(l)}</button>`).join('');
  return S.sub[key];
}

/* ---------- views ---------- */
function viewSummary(ctx) {
  const G = group(i => T.pl[i], ctx.A, ctx.m), GB = ctx.B ? group(i => T.pl[i], ctx.B, ctx.m) : new Map();
  const rows = [...G.values()].map(g => ({ g, name: D.plat[g.k], prev: GB.get(g.k) }));
  const cols = [
    { k: 'name', h: 'Platform', cell: r => `<b>${esc(r.name)}</b>` },
    { k: 'av', h: 'Availability', num: 1, sort: r => r.g.av, cell: r => avCell(r.g.av), csv: r => pct(r.g.in, r.g.tot) }];
  if (ctx.cmp) cols.push({ k: 'chg', h: 'vs ' + ctx.cmp.label, num: 1, sort: r => r.prev ? r.g.av - r.prev.av : null, cell: r => r.prev ? delta(r.g.av, r.prev.av) : '<span class="hint">no data</span>', csv: r => r.prev ? (100 * (r.g.av - r.prev.av)).toFixed(1) : '' });
  cols.push(
    { k: 'stores', h: 'Dark stores', num: 1, sort: r => r.g.stores, cell: r => fmtInt(r.g.stores), csv: r => r.g.stores },
    { k: 'full', h: 'Stores fully out', num: 1, sort: r => r.g.fullOut, cell: r => `<span class="${r.g.fullOut ? 'bad' : ''}">${fmtInt(r.g.fullOut)}</span>`, csv: r => r.g.fullOut },
    { k: 'ci', h: 'Cities', num: 1, sort: r => r.g.ci.size, cell: r => r.g.ci.size, csv: r => r.g.ci.size },
    { k: 'pi', h: 'Pincodes', num: 1, sort: r => r.g.pi.size, cell: r => fmtInt(r.g.pi.size), csv: r => r.g.pi.size },
    { k: 'sk', h: 'SKUs', num: 1, sort: r => r.g.sk.size, cell: r => r.g.sk.size, csv: r => r.g.sk.size },
    { k: 'price', h: 'Avg price', num: 1, sort: r => r.g.price, cell: r => rupee(r.g.price), csv: r => r.g.price == null ? '' : Math.round(r.g.price) },
    { k: 'disc', h: 'Avg discount', num: 1, sort: r => r.g.disc, cell: r => pc1(r.g.disc), csv: r => r.g.disc == null ? '' : r.g.disc.toFixed(1) });
  const h = `<div class="card">${toolbar('sum', 'Platform summary', 'Availability = share of store × SKU checks not out of stock. Click a platform to open it.')}${tableBox('sum', { cols, rows, sort: { k: 'av', d: -1 }, onRow: r => { S.tab = r.g.k; render(); } })}</div>`;
  return [h, ['sum']];
}

const DIMS = {
  platform: ['Platform', i => T.pl[i], k => [D.plat[k], '']],
  state: ['State', i => T.stOf[i], k => [T.states[k], '']],
  city: ['City', i => T.ci[i], k => [D.city[k], D.citystate[k]]],
  pincode: ['Pincode', i => T.pi[i], k => [D.pin[k], '']],
  area: ['Area', i => T.ar[i], k => [D.area[k], '']],
  category: ['Category', i => T.catOf[i], k => [T.cats[k], '']],
  sku: ['SKU', i => T.sk[i], k => [D.sku[k], D.skucat[k]]]
};
function viewChanges(ctx) {
  if (!ctx.B) return [`<div class="card"><div class="empty"><b>Nothing to compare with</b>Choose a “Compare with” period above (there is no earlier day with data, or comparing is switched off).</div></div>`, []];
  const dims = (S.tab === 'all' ? ['platform'] : []).concat(['state', 'city', 'pincode', 'area', 'category', 'sku']);
  if (!dims.includes(S.chg.dim)) S.chg.dim = 'city';
  const [dl, keyOf, nameOf] = DIMS[S.chg.dim];
  const GA = group(keyOf, ctx.A, ctx.m), GB = group(keyOf, ctx.B, ctx.m), keys = new Set([...GA.keys(), ...GB.keys()]);
  let rows = [...keys].map(k => {
    const a = GA.get(k), b = GB.get(k), [name, sub] = nameOf(k);
    const d = a && b ? 100 * (a.av - b.av) : null;
    const st = !b ? 'Newly listed' : !a ? 'No longer listed' : d > 0.05 ? 'Better' : d < -0.05 ? 'Worse' : 'Same';
    return { k, a, b, name, sub, d, st };
  });
  const cnt = s => rows.filter(r => r.st === s).length;
  const chips = [['all', 'All ' + dl.toLowerCase() + (dl === 'City' ? '' : 's'), rows.length], ['Worse', 'Worse', cnt('Worse')], ['Better', 'Better', cnt('Better')], ['Newly listed', 'Newly listed', cnt('Newly listed')], ['No longer listed', 'No longer listed', cnt('No longer listed')], ['Same', 'Same', cnt('Same')]];
  if (dl === 'City') chips[0][1] = 'All cities';
  if (S.chg.show !== 'all') rows = rows.filter(r => r.st === S.chg.show);
  const pill = { Worse: 'b', Better: 'g', 'Newly listed': 'g', 'No longer listed': 'w', Same: '' };
  const cols = [
    { k: 'name', h: dl, cell: r => `<b>${esc(r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}`, csv: r => r.name },
    { k: 'b', h: ctx.cmp.label, num: 1, sort: r => r.b ? r.b.av : null, cell: r => r.b ? `<span class="${cls(r.b.av)}">${(100 * r.b.av).toFixed(1)}%</span>` : '—', csv: r => r.b ? (100 * r.b.av).toFixed(1) : '' },
    { k: 'a', h: ctx.cur.label, num: 1, sort: r => r.a ? r.a.av : null, cell: r => r.a ? avCell(r.a.av) : '—', csv: r => r.a ? (100 * r.a.av).toFixed(1) : '' },
    { k: 'd', h: 'Change (pts)', num: 1, sort: r => r.d, cell: r => r.d == null ? '—' : Math.abs(r.d) < 0.05 ? '<span class="hint">0.0</span>' : `<b class="${r.d > 0 ? 'up' : 'down'}">${r.d > 0 ? '▲' : '▼'} ${Math.abs(r.d).toFixed(1)}</b>`, csv: r => r.d == null ? '' : r.d.toFixed(1) },
    { k: 'stores', h: 'Stores', num: 1, sort: r => (r.a || r.b).stores, cell: r => fmtInt((r.a || r.b).stores), csv: r => (r.a || r.b).stores },
    { k: 'oos', h: 'Stores with a stock-out', num: 1, sort: r => r.a ? r.a.oosStores : null, cell: r => `<span class="${r.a && r.a.oosStores ? 'bad' : ''}">${r.a ? fmtInt(r.a.oosStores) : '—'}</span> <span class="hint">was ${r.b ? fmtInt(r.b.oosStores) : '—'}</span>`, csv: r => r.a ? r.a.oosStores : '' },
    { k: 'st', h: 'Status', cell: r => `<span class="pill ${pill[r.st]}">${r.st}</span>`, csv: r => r.st }];
  const dimSel = `<select data-chgdim aria-label="Group changes by">${dims.map(d => `<option value="${d}" ${d === S.chg.dim ? 'selected' : ''}>By ${DIMS[d][0].toLowerCase()}</option>`).join('')}</select>`;
  const filt = { state: 'state', city: 'city', category: 'cat', sku: 'sku' }[S.chg.dim];
  const h = `<div class="card">${toolbar('chg', `What changed · ${esc(ctx.cmp.label)} → ${esc(ctx.cur.label)}${S.tab === 'all' ? '' : ' · ' + esc(D.plat[S.tab])}`, 'Availability change in percentage points. Worst drops first; click a column to re-sort.' + (filt || S.chg.dim === 'platform' ? ' Click a row to filter by it.' : ''), dimSel, true)}
   <div class="subtabs">${chips.map(([v, l, n]) => `<button class="vbtn sm ${S.chg.show === v ? 'on' : ''}" data-chgshow="${v}">${l}<span class="c">${n}</span></button>`).join('')}</div>
   ${tableBox('chg', { cols, rows, sort: { k: 'd', d: 1 }, text: r => r.name + ' ' + r.sub, onRow: (filt || S.chg.dim === 'platform') ? r => { if (S.chg.dim === 'platform') S.tab = r.k; else { S.f[filt] = r.name; if (filt === 'city') S.f.state = ''; fillFilters(); } render(); } : null })}</div>`;
  return [h, ['chg']];
}

function viewTrend(ctx) {
  const pl = tabPlat(), series = pl < 0 ? D.plat.map((p, i) => i) : [pl], perDay = {};
  for (const d of D.days) {
    const s = T.s[d], o = { in: new Float64Array(8), tot: new Float64Array(8), st: new Set(), ps: 0, pn: 0 };
    const px = T.px[d];
    for (let i = 0; i < P; i++) { const v = s[i]; if (!v || !ctx.m[i]) continue; const p = T.pl[i]; o.tot[p]++; o.tot[7]++; if (v === 1) { o.in[p]++; o.in[7]++; if (px[i] === px[i]) { o.ps += px[i]; o.pn++; } } o.st.add(T.so[i]); }
    perDay[d] = o;
  }
  const W = 1000, H = 300, L = 44, R = 12, Tp = 12, Bt = 28, x = d => L + (d - 1) * (W - L - R) / (T.last - 1 || 1), y = v => Tp + (1 - v) * (H - Tp - Bt);
  const A = new Set(ctx.cur.days), B = new Set(ctx.cmp ? ctx.cmp.days : []);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Availability by day">`;
  const band = (set, color, op) => { let s = ''; const w = (W - L - R) / (T.last - 1 || 1); for (const d of set) s += `<rect x="${x(d) - w / 2}" y="${Tp}" width="${w}" height="${H - Tp - Bt}" fill="${color}" opacity="${op}"/>`; return s; };
  svg += band(B, 'var(--warn)', 0.10) + band(A, 'var(--accent)', 0.12);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) svg += `<line class="ax" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`;
  for (let d = 1; d <= T.last; d++) svg += `<text x="${x(d)}" y="${H - 8}" text-anchor="middle" ${T.dayset.has(d) ? '' : 'opacity=".45"'}>${d}</text>`;
  const line = (idx, color, wdt) => {
    let s = '', seg2 = [], prev = null;
    const flush = () => { if (seg2.length > 1) s += `<polyline fill="none" stroke="${color}" stroke-width="${wdt}" stroke-linejoin="round" points="${seg2.join(' ')}"/>`; seg2 = []; };
    for (const d of D.days) {
      const o = perDay[d]; if (!o.tot[idx]) { flush(); prev = null; continue; }
      if (prev != null && d - prev > 1) { const a = seg2[seg2.length - 1].split(','); flush(); s += `<line class="gap" x1="${a[0]}" y1="${a[1]}" x2="${x(d)}" y2="${y(o.in[idx] / o.tot[idx])}" stroke="${color}"/>`; }
      seg2.push(x(d).toFixed(1) + ',' + y(o.in[idx] / o.tot[idx]).toFixed(1)); prev = d;
      s += `<circle cx="${x(d).toFixed(1)}" cy="${y(o.in[idx] / o.tot[idx]).toFixed(1)}" r="${wdt + 0.6}" fill="${color}"><title>${dname(d)} · ${idx === 7 ? 'All platforms' : D.plat[idx]} · ${pct(o.in[idx], o.tot[idx])}</title></circle>`;
    }
    flush(); return s;
  };
  for (const i of series) svg += line(i, PCOL[i], 1.8);
  if (pl < 0) svg += line(7, 'var(--ink)', 2.6);
  svg += '</svg>';
  const legend = (pl < 0 ? [['var(--ink)', 'All platforms']] : []).concat(series.map(i => [PCOL[i], D.plat[i]])).map(([c, n]) => `<span class="lg"><span class="sw" style="background:${c}"></span>${esc(n)}</span>`).join('') + `<span class="lg"><i style="background:color-mix(in srgb,var(--accent) 25%,transparent)"></i>selected period</span><span class="lg"><i style="background:color-mix(in srgb,var(--warn) 25%,transparent)"></i>compared with</span>`;
  const rows = D.days.map(d => ({ d, o: perDay[d] })).filter(r => r.o.tot[7]);
  const cols = [{ k: 'd', h: 'Date', sort: r => r.d, cell: r => `<b>${dlong(r.d)}</b>`, csv: r => r.d + ' ' + MONTH + ' ' + YEAR }];
  if (pl < 0) {
    cols.push({ k: 'all', h: 'All platforms', raw: 1, sort: r => r.o.in[7] / r.o.tot[7], cell: r => heat(r.o.in[7] / r.o.tot[7]), csv: r => pct(r.o.in[7], r.o.tot[7]) });
    D.plat.forEach((p, i) => cols.push({ k: 'p' + i, h: p, raw: 1, sort: r => r.o.tot[i] ? r.o.in[i] / r.o.tot[i] : null, cell: r => heat(r.o.tot[i] ? r.o.in[i] / r.o.tot[i] : null), csv: r => r.o.tot[i] ? pct(r.o.in[i], r.o.tot[i]) : '' }));
  } else {
    cols.push({ k: 'av', h: 'Availability', num: 1, sort: r => r.o.in[7] / r.o.tot[7], cell: r => avCell(r.o.in[7] / r.o.tot[7]), csv: r => pct(r.o.in[7], r.o.tot[7]) },
      { k: 'chk', h: 'Checks', num: 1, sort: r => r.o.tot[7], cell: r => fmtInt(r.o.tot[7]), csv: r => r.o.tot[7] },
      { k: 'in', h: 'In stock', num: 1, sort: r => r.o.in[7], cell: r => fmtInt(r.o.in[7]), csv: r => r.o.in[7] },
      { k: 'st', h: 'Dark stores', num: 1, sort: r => r.o.st.size, cell: r => fmtInt(r.o.st.size), csv: r => r.o.st.size },
      { k: 'pr', h: 'Avg price', num: 1, sort: r => r.o.pn ? r.o.ps / r.o.pn : null, cell: r => rupee(r.o.pn ? r.o.ps / r.o.pn : null), csv: r => r.o.pn ? Math.round(r.o.ps / r.o.pn) : '' });
  }
  const h = `<div class="card trend">${toolbar('trend', 'Day by day' + (pl < 0 ? '' : ' · ' + esc(D.plat[pl])), 'Availability on every day with data, for the filters above. Dashed joins cross days with no data. Click a row to open that day.')}
    ${svg}<div class="legend" style="margin-bottom:16px">${legend}</div>${tableBox('trend', { cols, rows, sort: { k: 'd', d: 1 }, sel: r => A.has(r.d), onRow: r => { S.per.mode = 'day'; S.per.day = r.d; render(); } })}</div>`;
  return [h, ['trend']];
}

function matrix(id, title, desc, keyOf, nameOf, ctx, filt, label) {
  const G = group(i => keyOf(i) * 8 + T.pl[i], ctx.A, ctx.m), R = group(keyOf, ctx.A, ctx.m);
  const rows = [...R.values()].map(g => { const [name, sub] = nameOf(g.k); return { g, name, sub, p: D.plat.map((_, j) => G.get(g.k * 8 + j) || null) }; });
  const cols = [{ k: 'name', h: label, cell: r => `<b>${esc(r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}`, csv: r => r.name },
  { k: 'on', h: 'On', num: 1, sort: r => r.g.pl.size, cell: r => r.g.pl.size + '/' + D.plat.length, csv: r => r.g.pl.size },
  { k: 'ov', h: 'Overall', raw: 1, sort: r => r.g.av, cell: r => heat(r.g.av), csv: r => pct(r.g.in, r.g.tot) }];
  D.plat.forEach((p, j) => cols.push({ k: 'p' + j, h: p, raw: 1, sort: r => r.p[j] ? r.p[j].av : null, cell: r => heat(r.p[j] ? r.p[j].av : null), csv: r => r.p[j] ? pct(r.p[j].in, r.p[j].tot) : '' }));
  return [`<div class="card">${toolbar(id, title, desc, '', true)}${tableBox(id, { cols, rows, sort: { k: 'name', d: 1 }, text: r => r.name + ' ' + r.sub, onRow: filt ? r => { S.f[filt] = r.name; if (filt === 'city') S.f.state = ''; fillFilters(); render(); } : null })}</div>`, [id]];
}

function placeDetail(ctx) {
  const pk = S.pick.place; if (!pk) return '';
  const m2 = new Uint8Array(P), f = pk.fn;
  for (let i = 0; i < P; i++) if (ctx.m[i] && f(i)) m2[i] = 1;
  const G = group(i => T.sk[i], ctx.A, m2), rows = [...G.values()].map(g => ({ g, name: D.sku[g.k], cat: D.skucat[g.k] }));
  const cols = [{ k: 'name', h: 'SKU', cell: r => `<b>${esc(r.name)}</b><small>${esc(r.cat)}</small>`, csv: r => r.name },
  { k: 'st', h: 'Stores', num: 1, sort: r => r.g.stores, cell: r => fmtInt(r.g.stores), csv: r => r.g.stores },
  { k: 'oos', h: 'Stores with it out', num: 1, sort: r => r.g.oosStores, cell: r => `<span class="${r.g.oosStores ? 'bad' : ''}">${fmtInt(r.g.oosStores)}</span>`, csv: r => r.g.oosStores },
  { k: 'av', h: 'Availability', num: 1, sort: r => r.g.av, cell: r => avCell(r.g.av), csv: r => pct(r.g.in, r.g.tot) },
  { k: 'pr', h: 'Price', num: 1, sort: r => r.g.price, cell: r => rupee(r.g.price), csv: r => r.g.price == null ? '' : Math.round(r.g.price) }];
  return `<div class="card detail"><button class="btn close" data-close="place">Close</button><h3>${esc(pk.label)}</h3>${toolbar('place', 'SKUs here', 'Every SKU checked in this place for the selected period, worst first.')}${tableBox('place', { cols, rows, sort: { k: 'av', d: 1 } })}</div>`;
}

function viewCover(ctx) {
  const levels = { state: 'state', city: 'city', pincode: 'pincode', area: 'area' };
  const [dl, keyOf, nameOf] = DIMS[levels[S.cov] || 'city'];
  const G = group(keyOf, ctx.A, ctx.m), rows = [...G.values()].map(g => { const [name, sub] = nameOf(g.k); return { g, name, sub, st: statusOf(g) }; });
  const c = s => rows.filter(r => r.st[0] === s).length;
  const cols = [{ k: 'name', h: dl, cell: r => `<b>${esc(r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}`, csv: r => r.name },
  { k: 'st', h: 'Stores', num: 1, sort: r => r.g.stores, cell: r => fmtInt(r.g.stores), csv: r => r.g.stores },
  { k: 'fo', h: 'Stores fully out', num: 1, sort: r => r.g.fullOut, cell: r => `<span class="${r.g.fullOut ? 'bad' : ''}">${fmtInt(r.g.fullOut)}</span>`, csv: r => r.g.fullOut },
  { k: 'sk', h: 'SKUs', num: 1, sort: r => r.g.sk.size, cell: r => r.g.sk.size, csv: r => r.g.sk.size },
  { k: 'av', h: 'Availability', num: 1, sort: r => r.g.av, cell: r => avCell(r.g.av), csv: r => pct(r.g.in, r.g.tot) },
  { k: 'status', h: 'Status', sort: r => r.st[0], cell: r => `<span class="pill ${r.st[1]}">${r.st[0]}</span>`, csv: r => r.st[0] }];
  const pn = esc(D.plat[S.tab]);
  const h = `<div class="card">${toolbar('cov', `Served on ${pn} <span class="cnt">${rows.length}</span>`, `${c('Healthy')} healthy · ${c('Patchy')} patchy · ${c('Poor')} poor · ${c('All out of stock')} all out of stock. Click a row for SKU detail.`, seg('cov', [['state', 'By state'], ['city', 'By city'], ['pincode', 'By pincode'], ['area', 'By area']], S.cov), true)}
   ${tableBox('cov', { cols, rows, sort: { k: 'av', d: 1 }, text: r => r.name + ' ' + r.sub, sel: r => S.pick.place && S.pick.place.id === S.cov + r.g.k, onRow: r => { const k = r.g.k, kf = keyOf; S.pick.place = { id: S.cov + k, label: r.name + (r.sub ? ', ' + r.sub : '') + ' · ' + D.plat[S.tab], fn: i => kf(i) === k }; render(true); } })}</div>` + placeDetail(ctx);
  return [h, ['cov', 'place']];
}

function viewCats(ctx) {
  if (S.tab === 'all') return matrix('mcat', 'Categories × platforms', 'Category availability on each platform. Click a row to filter by it.', i => T.catOf[i], k => [T.cats[k], ''], ctx, 'cat', 'Category');
  const G = group(i => T.catOf[i], ctx.A, ctx.m), all = group(i => T.catOf[i], ctx.A, mask(-1));
  const rows = [...G.values()].map(g => ({ g, name: T.cats[g.k], all: all.get(g.k) }));
  const pn = esc(D.plat[S.tab]);
  const cols = [{ k: 'name', h: 'Category', cell: r => `<b>${esc(r.name)}</b>` },
  { k: 'sk', h: 'SKUs', num: 1, sort: r => r.g.sk.size, cell: r => r.g.sk.size, csv: r => r.g.sk.size },
  { k: 'st', h: 'Stores', num: 1, sort: r => r.g.stores, cell: r => fmtInt(r.g.stores), csv: r => r.g.stores },
  { k: 'ci', h: 'Cities', num: 1, sort: r => r.g.ci.size, cell: r => r.g.ci.size, csv: r => r.g.ci.size },
  { k: 'oo', h: 'Stores with a stock-out', num: 1, sort: r => r.g.oosStores, cell: r => `<span class="bad">${fmtInt(r.g.oosStores)}</span> <span class="hint">${pct(r.g.oosStores, r.g.stores)}</span>`, csv: r => r.g.oosStores },
  { k: 'ox', h: 'Out-of-stock checks', num: 1, sort: r => r.g.tot - r.g.in, cell: r => `<span class="bad">${fmtInt(r.g.tot - r.g.in)}</span> <span class="hint">of ${fmtInt(r.g.tot)}</span>`, csv: r => r.g.tot - r.g.in },
  { k: 'av', h: 'Availability', num: 1, sort: r => r.g.av, cell: r => avCell(r.g.av), csv: r => pct(r.g.in, r.g.tot) },
  { k: 'all', h: 'All platforms', num: 1, sort: r => r.all ? r.all.av : null, cell: r => r.all ? (100 * r.all.av).toFixed(1) + '%' : '—', csv: r => r.all ? pct(r.all.in, r.all.tot) : '' },
  { k: 'di', h: 'Avg disc.', num: 1, sort: r => r.g.disc, cell: r => pc1(r.g.disc), csv: r => r.g.disc == null ? '' : r.g.disc.toFixed(1) }];
  const C = group(i => T.ci[i], ctx.A, ctx.m), top = [...C.values()].sort((a, b) => b.stores - a.stores).slice(0, 14);
  const X = group(i => T.catOf[i] * 512 + T.ci[i], ctx.A, ctx.m);
  let mx = '';
  if (top.length > 1) {
    mx = `<h2 style="margin-top:22px">Category × biggest cities</h2><p class="cd">${top.length} cities with the most ${pn} dark stores. “—” means the category isn’t listed there.</p><div class="tw"><table><thead><tr><th>Category</th>${top.map(c => `<th class="r">${esc(D.city[c.k])}</th>`).join('')}</tr></thead><tbody>` +
      rows.map(r => `<tr><td><b>${esc(r.name)}</b></td>${top.map(c => { const g = X.get(r.g.k * 512 + c.k); return heat(g ? g.av : null); }).join('')}</tr>`).join('') + '</tbody></table></div>';
  }
  const h = `<div class="card">${toolbar('pcat', `Category availability on ${pn}`, 'Stores with a stock-out = dark stores where at least one SKU in the category is out. Availability is in-stock checks ÷ all checks. Click a category to see its SKUs.')}
   ${tableBox('pcat', { cols, rows, sort: { k: 'av', d: 1 }, onRow: r => { S.f.cat = r.name; S.f.sku = ''; S.sub.plat = 'skus'; fillFilters(); render(); } })}${mx}</div>`;
  return [h, ['pcat']];
}

function skuDetail(ctx) {
  const k = S.pick.sku; if (k == null) return '';
  const m2 = new Uint8Array(P), mAll = new Uint8Array(P);
  for (let i = 0; i < P; i++) { if (ctx.m[i]) { mAll[i] = 1; if (T.sk[i] === k) m2[i] = 1; } }
  const G = group(i => T.ci[i], ctx.A, m2), served = group(i => T.ci[i], ctx.A, mAll);
  const rows = [...G.values()].map(g => ({ g, name: D.city[g.k], sub: D.citystate[g.k] }));
  const missing = [...served.keys()].filter(c => !G.has(c)).map(c => D.city[c]).sort();
  const cols = [{ k: 'name', h: 'City', cell: r => `<b>${esc(r.name)}</b><small>${esc(r.sub)}</small>`, csv: r => r.name },
  { k: 'st', h: 'Stores', num: 1, sort: r => r.g.stores, cell: r => fmtInt(r.g.stores), csv: r => r.g.stores },
  { k: 'oos', h: 'Stores with it out', num: 1, sort: r => r.g.oosStores, cell: r => `<span class="${r.g.oosStores ? 'bad' : ''}">${fmtInt(r.g.oosStores)}</span>`, csv: r => r.g.oosStores },
  { k: 'av', h: 'Availability', num: 1, sort: r => r.g.av, cell: r => avCell(r.g.av), csv: r => pct(r.g.in, r.g.tot) },
  { k: 'pr', h: 'Price', num: 1, sort: r => r.g.price, cell: r => rupee(r.g.price), csv: r => r.g.price == null ? '' : Math.round(r.g.price) }];
  return `<div class="card detail"><button class="btn close" data-close="sku">Close</button><h3>${esc(D.sku[k])} · ${esc(D.plat[S.tab])}</h3>${toolbar('skud', 'Where it is out of stock', 'Cities that list this SKU, worst first.', '', true)}${tableBox('skud', { cols, rows, sort: { k: 'av', d: 1 }, text: r => r.name })}
   <div class="note"><b>${missing.length} served cit${missing.length === 1 ? 'y doesn’t' : 'ies don’t'} list it:</b> ${missing.length ? esc(missing.join(', ')) : 'none'}.</div></div>`;
}
function viewSkus(ctx) {
  if (S.tab === 'all') return matrix('msku', 'SKUs × platforms', 'SKU availability on each platform. “—” means the SKU is not listed there. Click a row to filter by it.', i => T.sk[i], k => [D.sku[k], D.skucat[k]], ctx, 'sku', 'SKU');
  const G = group(i => T.sk[i], ctx.A, ctx.m), tot = one(ctx.A, ctx.m), nc = tot ? tot.ci.size : 0;
  const rows = [...G.values()].map(g => ({ g, name: D.sku[g.k], cat: D.skucat[g.k] }));
  const cols = [{ k: 'name', h: 'SKU', cell: r => `<b>${esc(r.name)}</b>`, csv: r => r.name },
  { k: 'cat', h: 'Category' },
  { k: 'st', h: 'Stores', num: 1, sort: r => r.g.stores, cell: r => fmtInt(r.g.stores), csv: r => r.g.stores },
  { k: 'oos', h: 'Stores with it out', num: 1, sort: r => r.g.oosStores, cell: r => `<span class="${r.g.oosStores ? 'bad' : ''}">${fmtInt(r.g.oosStores)}</span>`, csv: r => r.g.oosStores },
  { k: 'av', h: 'Availability', num: 1, sort: r => r.g.av, cell: r => avCell(r.g.av), csv: r => pct(r.g.in, r.g.tot) },
  { k: 'nl', h: 'Cities not listed', num: 1, sort: r => nc - r.g.ci.size, cell: r => nc - r.g.ci.size ? `${nc - r.g.ci.size}/${nc}` : '0', csv: r => nc - r.g.ci.size },
  { k: 'pr', h: 'Price', num: 1, sort: r => r.g.price, cell: r => rupee(r.g.price), csv: r => r.g.price == null ? '' : Math.round(r.g.price) },
  { k: 'mrp', h: 'MRP', num: 1, sort: r => r.g.mrp, cell: r => rupee(r.g.mrp), csv: r => r.g.mrp == null ? '' : Math.round(r.g.mrp) },
  { k: 'di', h: 'Disc.', num: 1, sort: r => r.g.disc, cell: r => pc1(r.g.disc), csv: r => r.g.disc == null ? '' : r.g.disc.toFixed(1) },
  { k: 'inv', h: 'Avg inv.', num: 1, sort: r => r.g.inv, cell: r => r.g.inv == null ? '—' : (Math.round(r.g.inv * 10) / 10), csv: r => r.g.inv == null ? '' : r.g.inv.toFixed(1) }];
  const h = `<div class="card">${toolbar('psku', `SKU availability on ${esc(D.plat[S.tab])} <span class="cnt">${rows.length}</span>`, 'Click a SKU to see where it is out of stock and which cities don’t list it. Avg inv. is the stock count the site shows, where it shows one (capped at 35).', '', true)}
   ${tableBox('psku', { cols, rows, sort: { k: 'av', d: 1 }, text: r => r.name + ' ' + r.cat, sel: r => S.pick.sku === r.g.k, onRow: r => { S.pick.sku = r.g.k; render(true); } })}</div>` + skuDetail(ctx);
  return [h, ['psku', 'skud']];
}

/* ---------- map ---------- */
function viewMap(ctx) {
  const lvl = S.map.level, geo = D.geo, pl = tabPlat();
  const keyOf = i => { const d = T.distOf[T.ci[i]]; return d == null ? null : (lvl === 'dist' ? d : d.split('|')[0]); };
  const G = group(keyOf, ctx.A, ctx.m);
  const other = pl >= 0 ? group(keyOf, ctx.A, mask(-1)) : new Map();
  const shapes = lvl === 'dist' ? geo.dists : geo.states;
  const klass = id => { const g = G.get(id); if (!g) return other.has(id) ? 'm-gap' : 'm-none'; return g.in === 0 ? 'm-out' : g.av >= S.th ? 'm-good' : g.av >= 0.5 ? 'm-warn' : 'm-bad'; };
  const cnt = { 'm-good': 0, 'm-warn': 0, 'm-bad': 0, 'm-out': 0, 'm-gap': 0 };
  let paths = '';
  for (const s of shapes) { const c = klass(s.id); if (c in cnt) cnt[c]++; paths += `<path class="shp ${c}" data-id="${esc(s.id)}" d="${s.d}"></path>`; }
  const outl = lvl === 'dist' ? `<g class="outl">${geo.states.map(s => `<path d="${s.d}"></path>`).join('')}</g>` : '';
  const vb = S.map.vb || [0, 0, geo.vb[0], geo.vb[1]];
  const name = id => lvl === 'dist' ? id.split('|')[1] : id, sub = id => lvl === 'dist' ? id.split('|')[0] : '';
  const rows = [...G.values()].map(g => ({ g, name: name(g.k), sub: sub(g.k) }));
  const cols = [{ k: 'name', h: lvl === 'dist' ? 'District' : 'State', cell: r => `<b>${esc(r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}`, csv: r => r.name },
  { k: 'st', h: 'Stores', num: 1, sort: r => r.g.stores, cell: r => fmtInt(r.g.stores), csv: r => r.g.stores },
  { k: 'av', h: 'Availability', num: 1, sort: r => r.g.av, cell: r => avCell(r.g.av), csv: r => pct(r.g.in, r.g.tot) }];
  const pick = id => { S.map.sel = id; S.pick.place = { id: 'map' + id, label: name(id) + (sub(id) ? ', ' + sub(id) : '') + ' · ' + (pl < 0 ? 'all platforms' : D.plat[pl]), fn: i => keyOf(i) === id }; render(true); };
  T.mapPick = pick; T.mapInfo = id => { const g = G.get(id); return `<b>${esc(name(id))}</b>${sub(id) ? ' <span class="hint">' + esc(sub(id)) + '</span>' : ''}<br>` + (g ? `${(100 * g.av).toFixed(1)}% available · ${fmtInt(g.stores)} store${g.stores > 1 ? 's' : ''} · ${g.sk.size} SKUs` : other.has(id) ? 'Only on other platforms' : 'No Tops listing'); };
  const lg = (c, l, n) => `<span class="lg"><i class="${c}"></i>${l}${n == null ? '' : ' <b>' + n + '</b>'}</span>`;
  const h = `<div class="card"><div class="toolbar"><div><h2>Map · ${pl < 0 ? 'All platforms' : esc(D.plat[pl])}</h2><p class="cd" style="margin:0">${G.size} ${lvl === 'dist' ? 'districts' : 'states'} served. Hover or tap to see availability, click for SKUs. Use + / − to zoom, drag to move.</p></div>
    <div class="r">${seg('maplvl', [['dist', 'Districts'], ['state', 'States']], lvl)} <button class="btn" data-zoom="1.6" aria-label="Zoom in">+</button><button class="btn" data-zoom="0.625" aria-label="Zoom out">−</button><button class="btn" data-zoom="fit">Fit data</button><button class="btn" data-zoom="all">All India</button></div></div>
    <div class="mapgrid"><div><div class="mapwrap"><svg id="imap" viewBox="${vb.join(' ')}" role="img" aria-label="Map of India coloured by availability">
      <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="hbg" width="6" height="6"/><line class="hln" x1="0" y1="0" x2="0" y2="6"/></pattern></defs>
      <g id="mshapes">${paths}</g>${outl}<path id="mhi" d=""></path><path id="msel" d="${S.map.sel ? (shapes.find(s => s.id === S.map.sel) || { d: '' }).d : ''}"></path></svg><div class="mtip" id="mtip"></div></div>
      <div class="legend">${lg('m-good', 'Healthy ≥' + Math.round(S.th * 100) + '%', cnt['m-good'])}${lg('m-warn', 'Patchy', cnt['m-warn'])}${lg('m-bad', 'Poor', cnt['m-bad'])}${lg('m-out', 'All out of stock', cnt['m-out'])}${pl >= 0 ? lg('m-gap', 'Only on other platforms', cnt['m-gap']) : ''}${lg('m-none', 'No Tops listing')}</div></div>
    <div class="mapside">${toolbar('mapl', 'Pick a place', 'Click a place on the map or in this list. Worst availability first.')}${tableBox('mapl', { cols, rows, sort: { k: 'av', d: 1 }, limit: 200, sel: r => S.map.sel === r.g.k, onRow: r => pick(r.g.k) })}</div></div></div>` + placeDetail(ctx);
  T.mapFit = () => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, any = false;
    document.querySelectorAll('#mshapes path').forEach(p => { if (!G.has(p.dataset.id)) return; const b = p.getBBox(); any = true; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height); });
    return any ? [x0 - 15, y0 - 15, x1 - x0 + 30, y1 - y0 + 30] : [0, 0, geo.vb[0], geo.vb[1]];
  };
  return [h, ['mapl', 'place'], bindMap];
}
function bindMap() {
  const svg = $('imap'); if (!svg) return;
  const tip = $('mtip'), hi = $('mhi');
  if (!S.map.vb) { S.map.vb = T.mapFit(); svg.setAttribute('viewBox', S.map.vb.join(' ')); }
  let drag = null, moved = false;
  svg.addEventListener('pointermove', e => {
    if (drag) {
      const r = svg.getBoundingClientRect(), k = S.map.vb[2] / r.width;
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) moved = true;
      S.map.vb = [drag.vb[0] - (e.clientX - drag.x) * k, drag.vb[1] - (e.clientY - drag.y) * k, drag.vb[2], drag.vb[3]];
      svg.setAttribute('viewBox', S.map.vb.join(' ')); tip.style.display = 'none'; return;
    }
    const p = e.target.closest && e.target.closest('path.shp');
    if (!p) { tip.style.display = 'none'; hi.setAttribute('d', ''); return; }
    hi.setAttribute('d', p.getAttribute('d'));
    const r = svg.parentNode.getBoundingClientRect();
    tip.innerHTML = T.mapInfo(p.dataset.id); tip.style.display = 'block';
    tip.style.left = Math.min(r.width - 200, Math.max(4, e.clientX - r.left + 12)) + 'px'; tip.style.top = (e.clientY - r.top + 14) + 'px';
  });
  svg.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, vb: S.map.vb.slice() }; moved = false; });
  const up = e => { const was = drag; drag = null; if (was && !moved) { const p = e.target.closest && e.target.closest('path.shp'); if (p && TABLES.mapl.rows.some(r => r.g.k === p.dataset.id)) T.mapPick(p.dataset.id); } };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointerleave', () => { drag = null; tip.style.display = 'none'; hi.setAttribute('d', ''); });
  svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
}
function zoom(f) {
  const svg = $('imap'); if (!svg) return;
  if (f === 'fit') S.map.vb = T.mapFit();
  else if (f === 'all') S.map.vb = [0, 0, D.geo.vb[0], D.geo.vb[1]];
  else { const v = S.map.vb, w = v[2] / f, h = v[3] / f; S.map.vb = [v[0] + (v[2] - w) / 2, v[1] + (v[3] - h) / 2, w, h]; }
  svg.setAttribute('viewBox', S.map.vb.join(' '));
}

/* ---------- search ranking ---------- */
function rankAgg(days, pl, cityIdx) {
  const set = new Set(days), M = new Map();
  for (const r of D.rk.r) {
    if (r[1] !== pl || !set.has(r[0])) continue;
    if (cityIdx >= 0 && r[3] !== cityIdx) continue;
    let g = M.get(r[2]);
    if (!g) { g = { q: r[2], n: 0, tb: 0, tbn: 0, ts: 0, tsn: 0, t10: 0, n10: 0, prod: new Map(), b1: new Map(), comp: new Map(), brands: new Map(), cities: new Set(), days: new Map() }; M.set(r[2], g); }
    g.n++; g.cities.add(r[3]);
    if (r[4] != null) { g.tb += r[4]; g.tbn++; g.prod.set(r[5], (g.prod.get(r[5]) || 0) + 1); const d = g.days.get(r[0]) || [0, 0]; d[0] += r[4]; d[1]++; g.days.set(r[0], d); }
    if (r[6] != null) { g.ts += r[6]; g.tsn++; }
    g.t10 += r[7]; g.n10 += r[8];
    g.b1.set(r[9], (g.b1.get(r[9]) || 0) + 1);
    if (r[11] != null) { const c = g.comp.get(r[10]) || [0, 0]; c[0] += r[11]; c[1]++; g.comp.set(r[10], c); }
    for (let j = 0; j < r[12].length; j += 2) { const b = g.brands.get(r[12][j]) || [0, 0]; b[0] += r[12][j + 1]; b[1]++; g.brands.set(r[12][j], b); }
  }
  return M;
}
const top1 = m => { let best = null, n = -1; for (const [k, v] of m) { const c = Array.isArray(v) ? v[1] : v; if (c > n) { n = c; best = k; } } return best; };
function viewRank(ctx) {
  const pl = S.tab, rk = D.rk, rdays = [...new Set(rk.r.filter(r => r[1] === pl).map(r => r[0]))].sort((a, b) => a - b);
  const note = (YEAR === 2026 && MONTH === 'Dec') ? `<div class="note">Search ranking was collected in two ways this month. <b>1–6 and 11–15 Dec:</b> 17 search terms in Delhi, Gurgaon, Noida, Kolkata and Lucknow on Blinkit, Zepto, Instamart and Flipkart Minutes (average position across stores). <b>From 17 Dec:</b> Blinkit only, 100 to 200 terms in 12 to 36 cities, up to three passes a day (average slot among the first 24 results). Positions before and after 16 Dec are therefore not measured the same way. No ranking was collected on 16 Dec.</div>` : `<div class="note">Search ranking is shown for the days and platforms where it was collected.</div>`;
  if (!rdays.length) return [`<div class="card"><div class="empty"><b>No search ranking for ${esc(D.plat[pl])}</b>Ranking was only collected on Blinkit, Zepto, Instamart and Flipkart Minutes.</div>${note}</div>`, []];
  const ci = S.f.city ? rk.city.indexOf(S.f.city) : -1;
  if (S.f.city && ci < 0) return [`<div class="card"><div class="empty"><b>No search ranking for ${esc(S.f.city)}</b>Ranking was collected in: ${esc(rk.city.join(', '))}.</div>${note}</div>`, []];
  const A = rankAgg(ctx.cur.days, pl, ci), B = ctx.cmp ? rankAgg(ctx.cmp.days, pl, ci) : new Map();
  if (!A.size) return [`<div class="card"><div class="empty"><b>No search ranking in this period</b>${esc(D.plat[pl])} ranking exists for: ${rdays.map(dname).join(', ')}.</div>${note}</div>`, []];
  const rows = [...A.values()].map(g => {
    const b = B.get(g.q), cb = top1(g.comp), cr = cb != null ? g.comp.get(cb) : null;
    return { g, term: rk.q[g.q], tb: g.tbn ? g.tb / g.tbn : null, prev: b && b.tbn ? b.tb / b.tbn : null, prod: g.tbn ? rk.prod[top1(g.prod)] : '', ts: g.tsn ? g.ts / g.tsn : null, t10: g.t10 / g.n, n10: g.n10 / g.n, b1: rk.brand[top1(g.b1)] || '', comp: cb != null ? rk.brand[cb] : '', compR: cr ? cr[0] / cr[1] : null };
  });
  const rnk = v => v == null ? '<span class="hint">none</span>' : '#' + (Math.round(v * 10) / 10);
  const cities = new Set(); rows.forEach(r => r.g.cities.forEach(c => cities.add(rk.city[c])));
  const cols = [{ k: 'term', h: 'Search term', cell: r => `<b>${esc(r.term)}</b>` },
  { k: 'tb', h: 'Your best organic', num: 1, sort: r => r.tb, cell: r => r.tb == null ? '<span class="bad">not shown</span>' : `<b class="${r.tb <= 3 ? 'good' : r.tb <= 10 ? 'warn' : 'bad'}">${rnk(r.tb)}</b>`, csv: r => r.tb == null ? '' : r.tb.toFixed(1) }];
  if (ctx.cmp) cols.push({ k: 'chg', h: 'vs ' + ctx.cmp.label, num: 1, sort: r => r.tb != null && r.prev != null ? r.tb - r.prev : null, cell: r => { if (r.tb == null || r.prev == null) return '<span class="hint">—</span>'; const d = r.tb - r.prev; return Math.abs(d) < 0.05 ? '<span class="hint">same</span>' : `<span class="${d < 0 ? 'up' : 'down'}">${d < 0 ? '▲ up ' : '▼ down '}${Math.abs(d).toFixed(1)}</span>`; }, csv: r => r.tb != null && r.prev != null ? (r.tb - r.prev).toFixed(1) : '' });
  cols.push({ k: 'prod', h: 'Best-ranked product' },
    { k: 'ts', h: 'Sponsored', num: 1, sort: r => r.ts, cell: r => rnk(r.ts), csv: r => r.ts == null ? '' : r.ts.toFixed(1) },
    { k: 't10', h: 'Yours in top 10', num: 1, sort: r => r.t10, cell: r => (Math.round(r.t10 * 10) / 10) + '/' + Math.round(r.n10), csv: r => r.t10.toFixed(1) },
    { k: 'b1', h: '#1 brand' },
    { k: 'comp', h: 'Best competitor', cell: r => r.comp ? `${esc(r.comp)} <span class="hint">${rnk(r.compR)}</span>` : '—', csv: r => r.comp });
  let det = '';
  if (S.pick.term != null && A.has(S.pick.term)) {
    const g = A.get(S.pick.term), br = [...g.brands.entries()].map(([b, v]) => ({ name: rk.brand[b], r: v[0] / v[1], n: v[1] })).filter(x => x.n / g.n >= 0.1).sort((a, b) => a.r - b.r).slice(0, 15);
    const dd = [...g.days.entries()].sort((a, b) => a[0] - b[0]);
    det = `<div class="card detail"><button class="btn close" data-close="term">Close</button><h3>“${esc(rk.q[g.q])}” · ${esc(D.plat[pl])}</h3>
     <p class="cd">Brands that most often reach the top organic positions for this term in the period. Lower is better.</p>
     <div class="tw"><table><thead><tr><th>Brand</th><th class="r">Avg best position</th><th class="r">Seen in</th></tr></thead><tbody>${br.map(b => `<tr class="${/^top'?s/i.test(b.name) ? 'own' : ''}"><td><b>${esc(b.name)}</b></td><td class="n">#${(Math.round(b.r * 10) / 10)}</td><td class="n">${Math.round(100 * b.n / g.n)}% of checks</td></tr>`).join('')}</tbody></table></div>
     ${dd.length > 1 ? `<div class="note"><b>Your best organic position by day:</b> ${dd.map(([d, v]) => `${dname(d)} #${(Math.round(10 * v[0] / v[1]) / 10)}`).join(' · ')}</div>` : ''}</div>`;
  }
  const h = `<div class="card">${toolbar('rank', `Search ranking on ${esc(D.plat[pl])} <span class="cnt">${rows.length} terms</span>`, `Cities: ${esc([...cities].sort().join(', '))}. Lower rank is better. Click a term to see every brand’s position.`, '', true)}
    ${tableBox('rank', { cols, rows, sort: { k: 'tb', d: 1 }, text: r => r.term + ' ' + r.prod, sel: r => S.pick.term === r.g.q, onRow: r => { S.pick.term = r.g.q; render(true); } })}${note}</div>` + det;
  return [h, ['rank']];
}

/* ---------- notes ---------- */
function renderNotes(ctx) {
  const missing = []; for (let d = 1; d <= T.last; d++) if (!T.dayset.has(d)) missing.push(d);
  const set = new Set(ctx.cur.days), un = new Map();
  for (const [d, p, s, n] of D.unc) if (set.has(d)) { const k = p + '|' + s; un.set(k, (un.get(k) || 0) + n); }
  const byP = new Map(); for (const [k, n] of un) { const [p, s] = k.split('|'); if (!byP.has(p)) byP.set(p, []); byP.get(p).push(fmtInt(n) + ' ' + (s === 'Error' ? 'not confirmed' : 'not serviceable')); }
  const part = D.partial.map(x => `${x.plat} on ${dname(x.day)} (${fmtInt(x.rows)} checks against a usual ${fmtInt(x.usual)})`);
  const bb = D.days.filter(d => { const s = T.s[d]; for (let i = 0; i < P; i++) if (T.pl[i] === 3 && s[i]) return true; return false; });
  $('notes').innerHTML = `<h2>About these numbers</h2><ul>
   <li><b>Availability</b> is in-stock store × SKU checks ÷ all checks. A product a store’s page does not list counts as out of stock. Over a week or range, every day’s checks are added together.</li>
   <li><b>No data</b> for ${missing.length ? missing.map(dname).join(', ') : 'no days'}: the daily check did not run, or did not finish, on those days.</li>
   <li><b>Left out as incomplete</b> (under 60% of that platform’s usual checks): ${part.length ? esc(part.join('; ')) : 'nothing'}.</li>
   <li><b>BBNow</b> is checked overnight and only has data for ${bb.map(dname).join(', ')}; each night’s result is shown on the morning it finished.</li>
   <li><b>Checks that could not be confirmed</b> in the selected period are left out, not counted as out of stock: ${byP.size ? [...byP].map(([p, l]) => esc(p) + ' ' + l.join(' and ')).join('; ') : 'none'}. (BBNow not counted here.)</li>
   <li>The <b>all-platform</b> figure covers whichever platforms were checked that day, so it moves a little when a platform is missing (see the gaps listed above).</li>
   <li>Prices and discounts are averages over in-stock checks. Healthy, patchy and poor use the “Healthy at” threshold above; patchy is 50% up to that threshold.</li></ul>`;
}

/* ---------- render ---------- */
function render(keepScroll) {
  const sy = window.scrollY;
  renderPeriod(); renderTabs(); renderKpis();
  const sub = renderSubtabs(), cur = curPeriod(), cmp = cmpPeriod(), m = mask(tabPlat());
  const ctx = { cur, cmp, m, A: agg(cur.days), B: cmp ? agg(cmp.days) : null };
  for (const k in TABLES) delete TABLES[k];
  const fn = { summary: viewSummary, changes: viewChanges, trend: viewTrend, map: viewMap, cities: c => matrix('mcity', 'Cities × platforms', 'Where each platform carries Tops. “—” means no listing on that platform in that city. Click a row to filter by it.', i => T.ci[i], k => [D.city[k], D.citystate[k]], c, 'city', 'City'), cats: viewCats, skus: viewSkus, cover: viewCover, rank: viewRank }[sub];
  const [html, tables, after] = fn(ctx);
  $('view').innerHTML = html;
  tables.forEach(drawTable);
  if (after) after();
  renderNotes(ctx);
  if (keepScroll) window.scrollTo(0, sy);
}

function bind() {
  document.addEventListener('click', e => {
    const t = e.target.closest('button,th,tr'); if (!t) return;
    const d = t.dataset;
    if (t.id === 'themeBtn') { const r = document.documentElement, dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; r.dataset.theme = dark ? 'light' : 'dark'; return; }
    if (t.id === 'resetF') { S.f = { state: '', city: '', cat: '', sku: '' }; S.th = 0.8; $('fTh').value = 80; fillFilters(); return render(); }
    if (d.pm) { S.per.mode = d.pm; if (d.pm === 'week') S.per.week = weekStart(S.per.day); S.rangeClick = 0; return render(); }
    if (d.cm) { S.cmp.mode = d.cm; if (d.cm === 'custom') { const c = cmpPeriod(); } return render(); }
    if (d.step) { const i = D.days.indexOf(S.per.day) + (+d.step); if (i >= 0 && i < D.days.length) { S.per.day = D.days[i]; render(); } return; }
    if (d.day) {
      const day = +d.day, p = S.per;
      if (p.mode === 'week') p.week = weekStart(day);
      else if (p.mode === 'range') { if (S.rangeClick % 2 === 0) { p.from = day; p.to = day; } else p.to = day; S.rangeClick++; }
      else { p.mode = 'day'; p.day = day; }
      return render();
    }
    if (d.tab) { S.tab = d.tab === 'all' ? 'all' : +d.tab; S.pick = { place: null, sku: null, term: null }; S.map.sel = null; return render(); }
    if (d.sub) { S.sub[S.tab === 'all' ? 'all' : 'plat'] = d.sub; S.pick.place = null; return render(); }
    if (d.chgshow) { S.chg.show = d.chgshow; return render(true); }
    if (d.seg === 'cov') { S.cov = d.v; S.pick.place = null; return render(true); }
    if (d.seg === 'maplvl') { S.map.level = d.v; S.map.sel = null; S.pick.place = null; return render(true); }
    if (d.zoom) return zoom(isNaN(+d.zoom) ? d.zoom : +d.zoom);
    if (d.close) { S.pick[d.close] = null; if (d.close === 'place') S.map.sel = null; return render(true); }
    if (d.copy) {
      const txt = csvOf(d.copy), done = ok => { const o = t.textContent; t.textContent = ok ? 'Copied' : 'Copy failed'; t.classList.toggle('copied', ok); setTimeout(() => { t.textContent = o; t.classList.remove('copied'); }, 1600); };
      try { navigator.clipboard.writeText(txt).then(() => done(true), () => done(false)); } catch (err) { done(false); }
      return;
    }
    if (t.tagName === 'TH' && d.tbl) { const cur = S.sorts[d.tbl] || TABLES[d.tbl].sort || {}; S.sorts[d.tbl] = { k: d.k, d: cur.k === d.k ? -cur.d : (TABLES[d.tbl].cols.find(c => c.k === d.k).num || TABLES[d.tbl].cols.find(c => c.k === d.k).raw ? -1 : 1) }; return drawTable(d.tbl); }
    if (t.tagName === 'TR' && d.tbl && TABLES[d.tbl] && TABLES[d.tbl].onRow) { const r = TABLES[d.tbl].shown[+d.i]; if (r) TABLES[d.tbl].onRow(r); }
  });
  document.addEventListener('change', e => {
    const t = e.target, v = t.value;
    if (t.id === 'selDay') S.per.day = +v;
    else if (t.id === 'selWeek') S.per.week = +v;
    else if (t.id === 'selFrom') S.per.from = +v;
    else if (t.id === 'selTo') S.per.to = +v;
    else if (t.id === 'cFrom') S.cmp.from = +v;
    else if (t.id === 'cTo') S.cmp.to = +v;
    else if (t.id === 'fState') { S.f.state = v; S.f.city = ''; fillFilters(); }
    else if (t.id === 'fCity') S.f.city = v;
    else if (t.id === 'fCat') { S.f.cat = v; S.f.sku = ''; fillFilters(); }
    else if (t.id === 'fSku') S.f.sku = v;
    else if (t.id === 'fTh') S.th = Math.min(100, Math.max(1, +v || 80)) / 100;
    else if (t.dataset.chgdim != null) { S.chg.dim = v; S.chg.show = 'all'; return render(true); }
    else return;
    S.pick = { place: null, sku: null, term: S.pick.term }; S.map.sel = null;
    render(t.id === 'fTh');
  });
  document.addEventListener('input', e => { const id = e.target.dataset && e.target.dataset.q; if (id) { S.q[id] = e.target.value; drawTable(id); } });
}
