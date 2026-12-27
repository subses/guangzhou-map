import * as ml from './lib/maplibre-gl.mjs';
import { layers, namedFlavor } from './lib/basemaps.js';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const CATS = { own: ['Наши отели', '🏨'], shop: ['Покупки', '🛍️'], food: ['Еда', '🍜'], museum: ['Музеи', '🏛️'], view: ['Виды', '🌆'], spa: ['Спа и отдых', '♨️'], event: ['События', '🎉'], tips: ['Перед поездкой', '🧳'] };
const CITIES = {
  gz: { name: 'Гуанчжоу', pack: 'guangzhou2.pack', bytes: 16316208, amap: 440100, center: [113.29, 23.15], zoom: 10, box: [113.05, 22.88, 113.6, 23.42] },
  ys: { name: 'Яншо', pack: 'yangshuo.pack', bytes: 10897110, amap: 450300, center: [110.45, 24.81], zoom: 9.7, box: [110, 24.6, 110.65, 25.85] },
  sz: { name: 'Шэньчжэнь', pack: 'shenzhen.pack', bytes: 21234863, amap: 440300, center: [114.02, 22.54], zoom: 10.2, box: [113.75, 22.42, 114.45, 22.86] } };
let city = 'gz'; try { if (CITIES[localStorage.city]) city = localStorage.city; } catch {}
const packs = {}, here = p => !p.city || p.city === city, inBox = (m, b) => m[0] > b[0] && m[0] < b[2] && m[1] > b[1] && m[1] < b[3];
let places = [], cat = '', open = null, me = null, map = null, pins = {};
let marks = {}; try { marks = JSON.parse(localStorage.marks || '{}'); } catch {}
const status = t => { $('#status').textContent = t; };
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 1800); };
async function copy(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }
  toast('Скопировано');
}
// Rough prices in rubles and dollars. The rate is the central bank's of 25 December 2026 and can be changed in the converter.
const RATE = { rub: 12.3, usd: 6.7 }; let rate = { ...RATE }; try { const v = JSON.parse(localStorage.rate || '{}'); for (const k in RATE) if (v[k] > 0) rate[k] = +v[k]; } catch {}
const nice = n => { const q = n < 1000 ? 10 : n < 5000 ? 50 : 100; return (Math.round(n / q) * q || Math.round(n)).toLocaleString('ru-RU'); };
const usd = n => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n)).toLocaleString('ru-RU');
const money = t => esc(t).replace(/(\d+)(?:–(\d+))? ¥/g, (m, a, b) => { const f = (g, k) => g(k(+a)) + (b ? '–' + g(k(+b)) : ''); return `${m} <span class="cv">(≈ ${f(nice, x => x * rate.rub)} ₽, ${f(usd, x => x / rate.usd)} $)</span>`; });
// Private places (hotels) live only in this phone: they come from a link after # or a pasted code, and never from the site.
let own = []; const KEYS = ['name', 'zh', 'when', 'address', 'about', 'metro', 'hours', 'price'];
const readOwn = t => JSON.parse(t).filter(h => CITIES[h.city]).map((h, i) => ({ ...Object.fromEntries(KEYS.map(k => [k, h[k] && String(h[k])])), city: h.city, lng: +h.lng || undefined, lat: +h.lat || undefined, approx: !!h.approx, id: 'own-' + i, cat: 'own', tips: (h.tips || []).map(String),
  phrases: [{ label: 'Таксисту', zh: `请送我们去${h.zh}，地址：${h.address}。`, ru: 'Отвезите нас, пожалуйста, в наш отель.' }, { label: 'Заселиться', zh: '你好，我们有预订，这是我们的护照。', ru: 'Здравствуйте, у нас бронь, вот наши паспорта.' }, { label: 'Оставить чемоданы', zh: '你好，可以把行李寄存在这里吗？', ru: 'Можно оставить здесь багаж?' }] }));
try { own = readOwn(localStorage.own || '[]'); } catch {}
async function addOwn(t) {
  try { const code = String(t).trim().split('#own=').pop(), z = code[0] === '~', b = Uint8Array.from(atob(code.slice(z).replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0));
    const j = await new Response(z ? new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : b).text();
    own = readOwn(j); if (!own.length) throw Error('empty'); localStorage.own = j; localStorage.ownCode = code; toast('Отели добавлены в этот телефон'); return true; }
  catch (e) { console.error(e); toast('Код не подошёл, скопируй его целиком'); return false; }
}
if (location.hash.startsWith('#own=')) { await addOwn(location.hash); history.replaceState(null, '', location.pathname); }
const dist = p => { if (!me || !p.lng) return null; const r = Math.PI / 180, a = Math.sin((p.lat - me[1]) * r / 2) ** 2 + Math.cos(me[1] * r) * Math.cos(p.lat * r) * Math.sin((p.lng - me[0]) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
const km = d => d == null ? '' : d < 1 ? Math.round(d * 1000) + ' м' : d.toFixed(1) + ' км';
const size = s => { $('#sheet').className = s; };
function list() {
  open = null; paint();
  const used = Object.keys(CATS).filter(c => places.some(p => here(p) && p.cat === c));
  const ps = places.filter(p => here(p) && (!cat || p.cat === cat)).sort((a, b) => (b.cat === 'own') - (a.cat === 'own') || (dist(a) ?? 0) - (dist(b) ?? 0));
  $('#body').innerHTML = `<div class="chips"><button data-cat="" aria-pressed="${!cat}">Все</button>${used.map(c => `<button data-cat="${c}" aria-pressed="${cat === c}">${CATS[c][1]} ${CATS[c][0]}</button>`).join('')}</div>` +
    ps.map(p => `<button class="row" data-id="${esc(p.id)}" style="--c:var(--${p.cat})"><span class="dot">${esc(p.emoji || CATS[p.cat][1])}</span><span><b>${esc(p.name)}</b><small>${marks[p.id] === 'been' ? 'Были' : marks[p.id] === 'want' ? 'Хочу' : esc(p.when || p.zh)}${p.mine ? ' · совет Claude' : ''}</small></span><em>${km(dist(p))}</em></button>`).join('') + (own.length ? '' : '<button class="btn" data-own>Добавить наши отели</button>');
}
function card(id, fly = true) {
  const p = places.find(x => x.id === id); if (!p) return list();
  open = id; paint(); size('mid');
  if (fly && map && p.lng) map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14), padding: innerWidth < 800 ? { bottom: innerHeight * .32 } : {} });
  const amap = q => `https://uri.amap.com/search?keyword=${encodeURIComponent(q)}&city=${CITIES[city].amap}&callnative=1`;
  const f = (t, v) => v ? `<dt>${t}</dt><dd>${money(v)}</dd>` : '';
  $('#body').innerHTML = `<button class="back" data-back>‹ Все места</button><h1>${esc(p.emoji || CATS[p.cat][1])} ${esc(p.name)}</h1><p class="zh" lang="zh-CN">${esc(p.zh)}</p>${p.mine ? '<span class="mine">Совет Claude, не из рилсов</span>' : ''}<div>${esc(p.about)}</div>
  ${p.when ? `<p class="when">${esc(p.when)}</p>` : ''}${p.now?.length ? `<h2>Идёт в ваши даты</h2>${p.now.map(n => `<div class="now"><b>${esc(n.name)}</b><span>${esc(n.when)}</span>${n.note ? `<small>${money(n.note)}</small>` : ''}</div>`).join('')}` : ''}
  ${(p.chains || []).map(c => `<div class="chain"><b>${esc(c.name)}</b> <span lang="zh-CN">${esc(c.zh)}</span><small>${money(c.about)}</small><div class="acts"><button class="btn" data-copy="${esc(c.zh)}">Скопировать</button><a class="btn" href="${esc(amap(c.zh))}" target="_blank" rel="noopener">Найти рядом</a></div></div>`).join('')}
  ${p.address ? `<h2>Адрес</h2><div class="addr" lang="zh-CN">${esc(p.address)}</div>` : ''}
  <div class="acts">${p.address ? `<button class="btn main" data-copy="${esc(p.address)}">Скопировать адрес</button><a class="btn" href="${esc(amap(p.search || p.zh))}" target="_blank" rel="noopener">Открыть в Amap</a>` : ''}${p.trip ? `<a class="btn" href="${esc(p.trip)}" target="_blank" rel="noopener">Trip.com</a>` : ''}
  <button class="btn" data-mark="want" aria-pressed="${marks[id] === 'want'}">Хочу</button><button class="btn" data-mark="been" aria-pressed="${marks[id] === 'been'}">Были</button></div>
  ${p.cat === 'own' && localStorage.ownCode ? `<button class="btn" data-copy="${esc(localStorage.ownCode)}">Скопировать код отелей</button><br>` : ''}${p.approx ? '<small>Точка на карте примерная, маршрут строй в Amap.</small>' : ''}
  ${p.phrases?.length ? `<h2>Показать на экране</h2>${p.phrases.map((q, i) => `<button class="ph" data-ph="${i}"><b>${esc(q.label)}</b><span>${esc(q.ru)}</span></button>`).join('')}` : ''}
  ${p.metro || p.hours || p.price || p.buy ? '<h2>Как и когда</h2>' : ''}<dl>${f('Как доехать', p.metro)}${f('Часы', p.hours)}${f('Цена', p.price)}${f('Где купить', p.buy)}</dl>
  ${p.tips?.length ? `<h2>Советы</h2><ul>${p.tips.map(t => `<li>${money(t)}</li>`).join('')}</ul>` : ''}
  ${p.check?.length ? `<div class="check"><b>Проверить заранее</b><ul>${p.check.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
  ${p.sources?.length ? `<h2>Откуда это</h2><div class="src">${p.sources.map(s => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join('<br>')}</div>` : ''}`;
  $('#body').scrollTop = 0;
}
// Stickers never move or change size. Only the names are chosen, once a zoom has ended, so they do not cover each other.
function names() {
  if (!map) return;
  const near = map.getZoom() >= 12.5, taken = [], ps = Object.keys(pins).filter(id => !pins[id].hidden).sort((a, b) => (b === open) - (a === open));
  for (const id of ps) {
    const e = pins[id], q = map.project(e.marker.getLngLat()), w = e.lastChild.textContent.length * 8 + 18, L = q.x - w / 2;
    const show = (near || id === open) && !taken.some(t => L < t[0] + t[2] && t[0] < L + w && Math.abs(q.y - t[1]) < 28);
    if (show) taken.push([L, q.y, w]); e.classList.toggle('named', show);
  }
}
function paint() { for (const id in pins) { pins[id].firstChild.classList.toggle('on', id === open); const p = places.find(x => x.id === id); pins[id].hidden = !!(cat && p?.cat !== cat); } names(); }
$('#body').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, p = places.find(x => x.id === open);
  if ('own' in d) { const t = prompt('Вставь код с отелями'); if (t) addOwn(t).then(ok => ok && setPlaces({ places })); } else if ('cat' in d) { cat = d.cat; list(); } else if (d.id) card(d.id); else if ('back' in d) { size(''); list(); } else if (d.copy) copy(d.copy);
  else if (d.mark) { marks[open] = marks[open] === d.mark ? undefined : d.mark; try { localStorage.marks = JSON.stringify(marks); } catch {} b.parentNode.querySelectorAll('[data-mark]').forEach(x => x.setAttribute('aria-pressed', marks[open] === x.dataset.mark)); }
  else if (d.ph) { const q = p.phrases[d.ph]; $('#showzh').textContent = q.zh; $('#showru').textContent = q.ru; $('#show').hidden = false; $('#showx').focus(); }
};
$('#showx').onclick = () => { $('#show').hidden = true; }; $('#showc').onclick = () => copy($('#showzh').textContent);
addEventListener('keydown', e => { if (e.key === 'Escape') $('#show').hidden = true; });
// The sheet follows the finger on its handle and snaps to the nearest of three heights. A plain tap steps through them.
{ const g = $('#grip'), sh = $('#sheet'), stops = [['', .34], ['mid', .62], ['full', .9]]; let d = null, moved = false;
  g.onpointerdown = e => { moved = false; d = { y: e.clientY, h: sh.offsetHeight, last: e.clientY, v: 0 }; g.setPointerCapture(e.pointerId); };
  g.onpointermove = e => { if (!d) return; const m = d.y - e.clientY; if (!moved && Math.abs(m) < 6) return; moved = true; d.v = d.last - e.clientY; d.last = e.clientY;
    sh.style.transition = 'none'; sh.style.height = Math.max(innerHeight * .2, Math.min(innerHeight * .92, d.h + m)) + 'px'; };
  const end = () => { if (!d) return; const h = (sh.offsetHeight + d.v * 8) / innerHeight; d = null; if (!moved) return;
    sh.style.transition = ''; sh.offsetHeight; size(stops.reduce((a, b) => Math.abs(b[1] - h) < Math.abs(a[1] - h) ? b : a)[0]); sh.style.height = ''; };
  g.onpointerup = end; g.onpointercancel = end;
  g.onclick = () => { if (moved) { moved = false; return; } const s = sh.className; size(s === '' ? 'mid' : s === 'mid' ? 'full' : ''); }; }
const putMe = () => { if (me && map) (meMark ||= new ml.Marker({ color: '#2f74b5', scale: .8 }).setLngLat(me).addTo(map)).setLngLat(me); };
let meMark;
// Converter: type into any of the three fields, the other two follow.
{ const F = { cny: $('#c-cny'), rub: $('#c-rub'), usd: $('#c-usd') }, K = { rub: $('#r-rub'), usd: $('#r-usd') }, num = e => parseFloat(e.value.replace(/\s/g, '').replace(',', '.')); let from = 'cny';
  const out = n => String(Math.round(n * 100) / 100).replace('.', ',');
  const calc = () => { const v = num(F[from]), y = from === 'cny' ? v : from === 'rub' ? v / rate.rub : v * rate.usd;
    for (const k in F) if (k !== from) F[k].value = isNaN(y) ? '' : k === 'cny' ? out(y) : k === 'rub' ? out(Math.round(y * rate.rub)) : out(y / rate.usd); };
  for (const k in F) { F[k].oninput = () => { from = k; calc(); }; F[k].onfocus = () => F[k].select(); }
  const save = () => { try { localStorage.rate = JSON.stringify(rate); } catch {} calc(); if (open) card(open, false); };
  for (const k in K) K[k].oninput = () => { const v = num(K[k]); if (v > 0) { rate[k] = v; save(); } };
  const fill = () => { for (const k in K) K[k].value = out(rate[k]); }, close = () => { $('#conv').hidden = true; };
  $('#money').onclick = () => { fill(); if (!F.cny.value) { from = 'cny'; F.cny.value = '100'; } calc(); $('#conv').hidden = false; F.cny.focus(); };
  $('#convx').onclick = close; $('#conv').onclick = e => { if (e.target.id === 'conv') close(); }; $('#r-reset').onclick = () => { rate = { ...RATE }; fill(); save(); };
  addEventListener('keydown', e => { if (e.key === 'Escape') close(); }); }
$('#locate').onclick = () => {
  if (!navigator.geolocation) return toast('Геолокация недоступна');
  toast('Ищу тебя…');
  navigator.geolocation.getCurrentPosition(g => {
    me = [g.coords.longitude, g.coords.latitude];
    const c = Object.keys(CITIES).find(k => inBox(me, CITIES[k].box));
    if (!c) toast('Ты пока не на наших картах'); else if (c !== city) { setCity(c, me); return; }
    if (map) { putMe(); if (c) map.easeTo({ center: me, zoom: 14 }); }
    if (!open) list();
  }, () => toast('Разреши доступ к геолокации'), { enableHighAccuracy: true, timeout: 15000 });
};
function setPlaces(j) {
  if (j) places = [...own, ...j.places.filter(p => p.cat !== 'own')]; for (const id in pins) { pins[id].marker.remove(); delete pins[id]; }
  if (map) for (const p of places.filter(p => p.lng && here(p))) { const e = document.createElement('div'); e.innerHTML = `<div class="pin" style="--c:var(--${p.cat})">${esc(p.emoji || CATS[p.cat][1])}</div><span class="lbl">${esc(p.name)}</span>`; e.className = 'mk'; e.setAttribute('role', 'button'); e.setAttribute('aria-label', p.name); e.onclick = v => { v.stopPropagation(); card(p.id); }; pins[p.id] = e; e.marker = new ml.Marker({ element: e, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map); }
  open ? card(open, false) : list();
}
// Each city map is one blob: [index length][index][gzipped tiles]
async function loadPack(c, quiet) {
  if (packs[c]) return;
  const { pack: url, bytes: total, name } = CITIES[c], cache = 'caches' in self ? await caches.open('pack-1') : null;
  let r = cache && await cache.match(url);
  if (!r) {
    r = await fetch(url); if (!r.ok) throw Error('map ' + r.status);
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; status(`Сохраняю карту, ${name}: ${Math.min(99, Math.round(got / total * 100))}%`); }
    r = new Response(new Blob(parts)); if (cache) await cache.put(url, r.clone());
  }
  if (quiet) return; // only saved for later, not kept in memory
  const buf = await r.arrayBuffer(), n = new DataView(buf).getUint32(0, true);
  packs[c] = { buf, n, idx: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) };
}
ml.addProtocol('pack', async q => {
  const [, c, k] = q.url.match(/^pack:\/\/(\w+)\/(.+)$/), p = packs[c], t = p?.idx[k]; if (!t) return { data: new ArrayBuffer(0) };
  return { data: await new Response(new Blob([new Uint8Array(p.buf, 4 + p.n + t[0], t[1])]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() };
});
const tabs = () => { $('#city').innerHTML = Object.keys(CITIES).map(c => `<button data-c="${c}" aria-pressed="${c === city}">${CITIES[c].name}</button>`).join(''); };
let turn = 0;
async function setCity(c, at) {
  const my = ++turn; city = c; cat = ''; try { localStorage.city = c; } catch {} tabs(); size('');
  for (const id in pins) { pins[id].marker.remove(); delete pins[id]; } meMark?.remove(); meMark = null; map?.remove(); map = null; list();
  try { await loadPack(c); } catch (e) { console.error(e); if (my === turn) status('Карта не загрузилась, список работает. Открой снова с интернетом'); return; }
  if (my !== turn) return; status(''); makeMap(at); setPlaces(); putMe();
}
$('#city').onclick = e => { const c = e.target.closest('button')?.dataset.c; if (c && c !== city) setCity(c); };
function makeMap(at) {
  const C = CITIES[city], B = C.box;
  const ls = layers('gz', namedFlavor('light'), { lang: 'zh-Hans' }).filter(l => l.type !== 'symbol' || !l.layout?.['icon-image'] || l.layout['text-field']);
  for (const l of ls) if (l.layout) for (const k in l.layout) if (k.startsWith('icon-')) delete l.layout[k];
  map = new ml.Map({ container: 'map', attributionControl: { compact: true }, center: at || C.center, zoom: at ? 14 : C.zoom, minZoom: 8, maxZoom: 18, dragRotate: false, pitchWithRotate: false,
    maxBounds: [[B[0] - .25, B[1] - .2], [B[2] + .25, B[3] + .2]],
    style: { version: 8, sources: { gz: { type: 'vector', tiles: [`pack://${city}/{z}/{x}/{y}`], minzoom: 0, maxzoom: 14, attribution: '© OpenStreetMap, Protomaps' } }, layers: ls } });
  map.touchZoomRotate.disableRotation(); map.on('zoomend', names); map.on('error', e => console.error(e.error?.message || e)); self.__map = map;
}
const j = await (await fetch('places.json')).json(); tabs(); setPlaces(j);
let swOk = false;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.onmessage = e => { if (e.data?.places) { setPlaces(e.data.places); toast('Места обновлены'); } };
  try { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; swOk = true; } catch (e) { console.error(e); }
}
try { await setCity(city); if (!map) throw Error('no map'); for (const c in CITIES) if (c !== city) await loadPack(c, true); if ('caches' in self) (await caches.open('pack-1')).delete('guangzhou.pack'); navigator.storage?.persist?.(); if (swOk) { status('Готово, работает без интернета'); setTimeout(() => status(''), 5000); } else status('Офлайн не сохранился. Закрой и открой ещё раз с интернетом'); }
catch (e) { console.error(e); status(map ? 'Не все города сохранились. Открой ещё раз с интернетом' : 'Карта не загрузилась, список работает. Открой снова с интернетом'); }
