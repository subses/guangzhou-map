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
let places = [], stations = {}, mode = false, cat = '', open = null, me = null, map = null, pins = {};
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
let own = [], trips = []; const KEYS = ['name', 'zh', 'when', 'address', 'about', 'metro', 'hours', 'price'];
const readOwn = t => JSON.parse(t).filter(h => CITIES[h.city]).map((h, i) => ({ ...Object.fromEntries(KEYS.map(k => [k, h[k] && String(h[k])])), city: h.city, lng: +h.lng || undefined, lat: +h.lat || undefined, approx: !!h.approx, id: 'own-' + i, cat: 'own', tips: (h.tips || []).map(String),
  phrases: [{ label: 'Таксисту', zh: `请送我们去${h.zh}，地址：${h.address}。`, ru: 'Отвезите нас, пожалуйста, в наш отель.' }, { label: 'Заселиться', zh: '你好，我们有预订，这是我们的护照。', ru: 'Здравствуйте, у нас бронь, вот наши паспорта.' }, { label: 'Оставить чемоданы', zh: '你好，可以把行李寄存在这里吗？', ru: 'Можно оставить здесь багаж?' }] }));
const readTrips = t => JSON.parse(t).filter(x => x.trip && CITIES[x.a] && CITIES[x.b]);
try { own = readOwn(localStorage.own || '[]'); trips = readTrips(localStorage.own || '[]'); } catch {}
// Short code: hotels and trips lie encrypted in places.json, so a changed train reaches the phones by itself.
let sealed = ''; const norm = t => (String(t).match(/\d+/g) || []).join('').replace(/^0+/, '');
async function unseal(pass) {
  const b = Uint8Array.from(atob(sealed), x => x.charCodeAt(0)), k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b.slice(0, 16), iterations: 600000 }, k, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const j = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, key, b.slice(28))), o = readOwn(j); if (!o.length) throw Error('empty');
  own = o; trips = readTrips(j); localStorage.own = j; localStorage.pass = pass; localStorage.seal = sealed; localStorage.removeItem('ownCode');
}
async function syncOwn() { if (!localStorage.pass || !sealed || localStorage.seal === sealed) return; try { await unseal(localStorage.pass); } catch (e) { console.error(e); } }
async function addOwn(t) {
  if (String(t).length < 60) { try { await unseal(norm(t)); toast('Готово, отели и поезда на карте'); return true; } catch (e) { console.error(e); toast('Число не подошло, попробуй ещё раз'); return false; } }
  try { const code = String(t).trim().split('#own=').pop(), z = code[0] === '~', b = Uint8Array.from(atob(code.slice(z).replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0));
    const j = await new Response(z ? new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : b).text();
    own = readOwn(j); if (!own.length) throw Error('empty'); trips = readTrips(j); localStorage.own = j; localStorage.ownCode = code; toast('Отели добавлены в этот телефон'); return true; }
  catch (e) { console.error(e); toast('Код не подошёл, скопируй его целиком'); return false; }
}
if (location.hash.startsWith('#own=')) { await addOwn(location.hash); history.replaceState(null, '', location.pathname); }
const dist = p => { if (!me || !p.lng) return null; const r = Math.PI / 180, a = Math.sin((p.lat - me[1]) * r / 2) ** 2 + Math.cos(me[1] * r) * Math.cos(p.lat * r) * Math.sin((p.lng - me[0]) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
const km = d => d == null ? '' : d < 1 ? Math.round(d * 1000) + ' м' : d.toFixed(1) + ' км';
const size = s => { $('#sheet').className = s; };
function list() {
  open = null; paint(); if (mode) return tripView();
  const used = Object.keys(CATS).filter(c => places.some(p => here(p) && p.cat === c));
  const ps = places.filter(p => here(p) && (!cat || p.cat === cat)).sort((a, b) => (b.cat === 'own') - (a.cat === 'own') || (dist(a) ?? 0) - (dist(b) ?? 0));
  $('#body').innerHTML = `<div class="chips"><button data-cat="" aria-pressed="${!cat}">Все</button>${used.map(c => `<button data-cat="${c}" aria-pressed="${cat === c}">${CATS[c][1]} ${CATS[c][0]}</button>`).join('')}</div>` +
    ps.map(p => `<button class="row" data-id="${esc(p.id)}" style="--c:var(--${p.cat})"><span class="dot">${esc(p.emoji || CATS[p.cat][1])}</span><span><b>${esc(p.name)}</b><small>${marks[p.id] === 'been' ? 'Были' : marks[p.id] === 'want' ? 'Хочу' : esc(p.when || p.zh)}${p.mine ? ' · совет Claude' : ''}</small></span><em>${km(dist(p))}</em></button>`).join('') + (localStorage.pass ? '' : '<button class="btn" data-own>Наш маршрут и отели</button>');
}
const amap = (q, c = city) => `https://uri.amap.com/search?keyword=${encodeURIComponent(q)}&city=${CITIES[c].amap}&callnative=1`;
// A ready question for DeepSeek: the app stays small, the details come from there.
const askText = p => `Расскажи подробнее: ${p.name}${p.zh ? ` (${p.zh})` : ''}.${p.city ? ` Город: ${CITIES[p.city].name}, Китай.` : ' Мы едем в Китай: Гуанчжоу, Яншо, Шэньчжэнь.'}${p.address ? ` Адрес: ${p.address}.` : ''}

Покажи фотографии или дай ссылки, где их посмотреть.
Что там самое интересное и сколько времени нужно?
Когда лучше приходить, сколько это стоит, нужна ли бронь или паспорт?
Какие нюансы иностранцу точно надо знать заранее?

Поищи свежую информацию в интернете. Отвечай по-русски, названия пиши ещё и на китайском.`;
const askBox = p => `<h2>Спросить DeepSeek</h2><div class="ask">${esc(askText(p))}</div><div class="acts"><button class="btn main" data-copy="${esc(askText(p))}">Скопировать вопрос</button><a class="btn" href="https://chat.deepseek.com/" target="_blank" rel="noopener">Открыть DeepSeek</a></div>`;
function card(id, fly = true) {
  const p = places.find(x => x.id === id); if (!p) return list();
  open = id; paint(); size('mid');
  if (fly && map && p.lng) map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14), padding: innerWidth < 800 ? { bottom: innerHeight * .32 } : {} });
    const f = (t, v) => v ? `<dt>${t}</dt><dd>${money(v)}</dd>` : '';
  $('#body').innerHTML = `<button class="back" data-back>‹ ${mode ? 'К поездке' : 'Все места'}</button><h1>${esc(p.emoji || CATS[p.cat][1])} ${esc(p.name)}</h1><p class="zh" lang="zh-CN">${esc(p.zh)}</p>${p.mine ? '<span class="mine">Совет Claude, не из рилсов</span>' : ''}<div>${esc(p.about)}</div>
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
  ${askBox(p)}
  ${p.sources?.length ? `<h2>Откуда это</h2><div class="src">${p.sources.map(s => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join('<br>')}</div>` : ''}`;
  $('#body').scrollTop = 0;
}
// Stickers never move or change size. Only the names are chosen, once a zoom has ended, so they do not cover each other.
function names() {
  if (!map) return;
  const near = mode || map.getZoom() >= 12.5, taken = [], ps = Object.keys(pins).filter(id => !pins[id].hidden).sort((a, b) => (b === open) - (a === open));
  for (const id of ps) {
    const e = pins[id], q = map.project(e.marker.getLngLat()), w = e.lastChild.textContent.length * 8 + 18, L = q.x - w / 2;
    const show = (near || id === open) && !taken.some(t => L < t[0] + t[2] && t[0] < L + w && Math.abs(q.y - t[1]) < 28);
    if (show) taken.push([L, q.y, w]); e.classList.toggle('named', show);
  }
}
function paint() { for (const id in pins) { pins[id].firstChild.classList.toggle('on', id === open); const p = places.find(x => x.id === id); pins[id].hidden = !!(!mode && cat && p?.cat !== cat); } names(); }
$('#body').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, p = places.find(x => x.id === open);
  if ('own' in d) { const t = prompt('Введите число даты вашего маршрута'); if (t) addOwn(t).then(ok => ok && (mode ? setMode(true) : setPlaces({ places }))); } else if ('cat' in d) { cat = d.cat; list(); } else if (d.id) card(d.id); else if ('back' in d) { size(mode ? 'mid' : ''); list(); } else if (d.trip) pickTrip(+d.trip); else if (d.way) setWay(d.way, +d.i); else if (d.go) goPoint(d.go); else if (d.say) say(d.say, d.ru); else if (d.copy) copy(d.copy);
  else if (d.mark) { marks[open] = marks[open] === d.mark ? undefined : d.mark; try { localStorage.marks = JSON.stringify(marks); } catch {} b.parentNode.querySelectorAll('[data-mark]').forEach(x => x.setAttribute('aria-pressed', marks[open] === x.dataset.mark)); }
  else if (d.ph) { const q = p.phrases[d.ph]; say(q.zh, q.ru); }
};
function say(zh, ru) { $('#showzh').textContent = zh; $('#showru').textContent = ru; $('#show').hidden = false; $('#showx').focus(); }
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
// Trip mode: only the hotels, stations and metro stops of one transfer, with the day step by step. Times follow from the train and the chosen transport.
let ti = 0, ways = {}; try { ways = JSON.parse(localStorage.ways || '{}'); } catch {}
const mins = t => { const [h, m] = t.split(':'); return h * 60 + +m; }, hm = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`, five = (n, f = Math.round) => f(n / 5) * 5;
const way = (t, side) => t[side][ways[t.d + side]] || t[side][0], WAY = { metro: ['🚇', 'Метро'], taxi: ['🚕', 'Такси'] };
function tripPins() {
  const t = trips[ti], out = []; if (!t) return out;
  for (const h of t.h) { const p = places.find(x => x.id === 'own-' + h); if (p) out.push(p); }
  for (const k of t.st) { const s = stations[k]; if (s) out.push({ ...s, id: 'st-' + k, cat: 'own', emoji: '🚉' }); }
  for (const side of ['out', 'to']) (way(t, side).pts || []).forEach((m, i) => out.push({ id: 'm-' + side + i, cat: 'own', emoji: '🚇', name: m[0], zh: m[1], city: m[2], lng: m[3], lat: m[4] }));
  return out;
}
// A dashed line only joins the points in order. It is not a route.
function legData() {
  const t = trips[ti], f = { type: 'FeatureCollection', features: [] }; if (!mode || !t) return f;
  const P = tripPins(), at = id => P.find(p => p.id === id), start = city === t.a, side = start ? 'out' : 'to', mid = P.filter(p => p.id.startsWith('m-' + side)), h = at('own-' + t.h[start ? 0 : 1]), s = at('st-' + t.st[start ? 0 : 1]);
  const c = (start ? [h, ...mid, s] : [s, ...mid, h]).filter(p => p?.lng).map(p => [p.lng, p.lat]); if (c.length > 1) f.features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } }); return f;
}
function fit() {
  map?.getSource('leg')?.setData(legData()); if (!map || !mode) return; const c = tripPins().filter(p => p.city === city && p.lng); if (!c.length) return;
  const x = c.map(p => p.lng), y = c.map(p => p.lat); map.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: innerWidth < 800 ? { top: 120, left: 70, right: 80, bottom: innerHeight * .32 + 30 } : 90, maxZoom: 14, duration: 400 });
}
function goPoint(id) { const p = tripPins().find(x => x.id === id); if (!p) return; const f = () => map?.easeTo({ center: [p.lng, p.lat], zoom: 14.5, padding: innerWidth < 800 ? { bottom: innerHeight * .32 } : {} }); size('mid'); p.city === city ? f() : setCity(p.city, [p.lng, p.lat]); }
function setWay(side, i) { const y = $('#body').scrollTop; ways[trips[ti].d + side] = i; try { localStorage.ways = JSON.stringify(ways); } catch {} setPlaces(); fit(); $('#body').scrollTop = y; }
function pickTrip(i) { ti = i; const t = trips[i]; tabs(); if (city !== t.a) setCity(t.a); else { setPlaces(); fit(); } $('#body').scrollTop = 0; }
function setMode(on) {
  mode = on; open = null; cat = ''; $('#trip').setAttribute('aria-pressed', on); size(on ? 'mid' : '');
  if (on && trips.length) { const n = new Date(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`, i = trips.findIndex(t => t.d >= day); pickTrip(i < 0 ? trips.length - 1 : i); }
  else { tabs(); setPlaces(); fit(); if (!on && map) map.easeTo({ center: CITIES[city].center, zoom: CITIES[city].zoom, padding: { top: 0, bottom: 0, left: 0, right: 0 } }); }
}
$('#trip').onclick = () => setMode(!mode);
function tripView() {
  const t = trips[ti]; if (!t) { $('#body').innerHTML = '<h1>🚕 Поездка</h1><p>Здесь будут переезды: отель, вокзал, поезд и дорога по шагам. Введите число даты вашего маршрута, и они появятся.</p><button class="btn main" data-own>Ввести число</button>'; return; }
  const A = stations[t.st[0]] || {}, B = stations[t.st[1]] || {}, hA = places.find(p => p.id === 'own-' + t.h[0]) || {}, hB = places.find(p => p.id === 'own-' + t.h[1]) || {}, o = way(t, 'out'), n = way(t, 'to');
  const leave = five(mins(t.dep) - t.buf - o.m, Math.floor), there = five(leave + o.m), home = five(mins(t.arr) + n.m);
  const ul = a => `<ul>${(a || []).map(x => `<li>${money(x)}</li>`).join('')}</ul>`, sayb = (l, zh, ru) => `<button class="btn" data-say="${esc(zh)}" data-ru="${esc(ru)}">${l}</button>`;
  const pick = side => t[side].length < 2 ? '' : `<div class="ways">${t[side].map((w, i) => `<button data-way="${side}" data-i="${i}" aria-pressed="${w === way(t, side)}">${WAY[w.k].join(' ')}<small>≈ ${w.m} мин</small></button>`).join('')}</div>`;
  const step = (time, e, title, sub, inner = '') => `<div class="st"><b class="tm">${time}</b><span class="em">${e}</span><div><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}${inner}</div></div>`;
  const acts = (...a) => `<div class="acts">${a.join('')}</div>`, onmap = id => `<button class="btn" data-go="${id}">На карте</button>`, nav = (q, c) => `<a class="btn" href="${esc(amap(q, c))}" target="_blank" rel="noopener">Маршрут в Amap</a>`;
  $('#body').innerHTML = `<div class="chips">${trips.map((x, i) => `<button data-trip="${i}" aria-pressed="${i === ti}">${esc(x.short)}</button>`).join('')}</div><h1>${CITIES[t.a].name} → ${CITIES[t.b].name}</h1><p class="zh">${esc(t.day)}</p>` +
    step(t.eat, '🍳', 'Завтрак', 'Соберите вещи, проверьте паспорта') +
    step('≈ ' + hm(leave), WAY[o.k][0], 'Выезжаете из отеля', o.k === 'taxi' ? `Такси вызови в ${hm(leave - 10)}` : 'Сдайте номер чуть раньше', pick('out') + ul(o.s) + acts(o.k === 'taxi' ? sayb('Показать водителю', `请送我们去${A.zh}，出发层。`, `Отвезите нас, пожалуйста: ${A.name}, вход на отправление.`) : onmap('m-out0'), nav(A.zh, t.a))) +
    step('≈ ' + hm(there), '🚉', esc(A.name), `<span lang="zh-CN">${esc(A.zh)}</span>`, ul(A.dep) + acts(sayb('Где вход с паспортом', '你好，我们用护照乘车，请问从哪里进站？', 'Мы едем по паспорту, где вход на вокзал?'), sayb('Где моя посадка', `请问${t.dep}开往${B.zh}的列车在哪个检票口？`, `Где посадка на поезд в ${t.dep}, ${B.name}?`), onmap('st-' + t.st[0]), nav(A.zh, t.a))) +
    `<div class="tr">` + step(t.dep, '🚄', `Поезд ${esc(t.no)}`, `${hm(mins(t.arr) - mins(t.dep)).replace(':', ' ч ')} мин в пути. Предварительно: сверь с билетом`, `<small>${esc(t.alt)}</small>`) + '</div>' +
    step(t.arr, '🚪', esc(B.name), `<span lang="zh-CN">${esc(B.zh)}</span>`, ul(B.arr) + acts(onmap('st-' + t.st[1]), sayb('Где такси', '请问出租车在哪里？', 'Где стоянка такси?'))) +
    step('', WAY[n.k][0], 'Дорога до отеля', '', pick('to') + ul(n.s) + acts(hB.zh ? sayb('Показать водителю', hB.phrases[0].zh, hB.phrases[0].ru) : '', n.k === 'metro' ? onmap('m-to0') : '', hB.zh ? nav(hB.zh, t.b) : '')) +
    step('≈ ' + hm(home), '🏨', esc(hB.name), esc(hB.hours), (hB.price?.startsWith('Не') ? `<small>${money(hB.price)}</small>` : '') + (hB.id ? acts(sayb('Заселиться', hB.phrases[1].zh, hB.phrases[1].ru), `<button class="btn" data-id="${hB.id}">Карточка отеля</button>`) : '')) +
    '<small class="fine">Время со знаком ≈ примерное. Пунктир на карте только соединяет точки, дорогу строй в Amap.</small>';
}
function setPlaces(j) {
  if (j?.stations) stations = j.stations; if (j) places = [...own, ...j.places.filter(p => p.cat !== 'own')]; for (const id in pins) { pins[id].marker.remove(); delete pins[id]; }
  if (map) for (const p of (mode ? tripPins() : places).filter(p => p.lng && here(p))) { const e = document.createElement('div'); e.innerHTML = `<div class="pin" style="--c:var(--${p.cat})">${esc(p.emoji || CATS[p.cat][1])}</div><span class="lbl">${esc(p.name)}</span>`; e.className = 'mk'; e.setAttribute('role', 'button'); e.setAttribute('aria-label', p.name); e.onclick = v => { v.stopPropagation(); places.includes(p) ? card(p.id) : goPoint(p.id); }; pins[p.id] = e; e.marker = new ml.Marker({ element: e, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map); }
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
const tabs = () => { $('#city').innerHTML = (mode && trips[ti] ? [trips[ti].a, trips[ti].b] : Object.keys(CITIES)).map(c => `<button data-c="${c}" aria-pressed="${c === city}">${CITIES[c].name}</button>`).join(''); };
let turn = 0;
async function setCity(c, at) {
  const my = ++turn; if (mode && trips[ti] && c !== trips[ti].a && c !== trips[ti].b) { mode = false; $('#trip').setAttribute('aria-pressed', false); }
  city = c; cat = ''; try { localStorage.city = c; } catch {} tabs(); size(mode ? 'mid' : '');
  for (const id in pins) { pins[id].marker.remove(); delete pins[id]; } meMark?.remove(); meMark = null; map?.remove(); map = null; list();
  try { await loadPack(c); } catch (e) { console.error(e); if (my === turn) status('Карта не загрузилась, список работает. Открой снова с интернетом'); return; }
  if (my !== turn) return; status(''); makeMap(at); setPlaces(); putMe(); if (mode && !at) fit();
}
$('#city').onclick = e => { const c = e.target.closest('button')?.dataset.c; if (c && c !== city) setCity(c); };
function makeMap(at) {
  const C = CITIES[city], B = C.box;
  const ls = layers('gz', namedFlavor('light'), { lang: 'zh-Hans' }).filter(l => l.type !== 'symbol' || !l.layout?.['icon-image'] || l.layout['text-field']);
  for (const l of ls) if (l.layout) for (const k in l.layout) if (k.startsWith('icon-')) delete l.layout[k];
  map = new ml.Map({ container: 'map', attributionControl: { compact: true }, center: at || C.center, zoom: at ? 14 : C.zoom, minZoom: 8, maxZoom: 18, dragRotate: false, pitchWithRotate: false,
    maxBounds: [[B[0] - .25, B[1] - .2], [B[2] + .25, B[3] + .2]],
    style: { version: 8, sources: { gz: { type: 'vector', tiles: [`pack://${city}/{z}/{x}/{y}`], minzoom: 0, maxzoom: 14, attribution: '© OpenStreetMap, Protomaps' }, leg: { type: 'geojson', data: legData() } }, layers: [...ls, { id: 'leg', type: 'line', source: 'leg', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#c2452d', 'line-width': 4, 'line-dasharray': [.2, 2] } }] } });
  map.touchZoomRotate.disableRotation(); map.on('zoomend', names); map.on('error', e => console.error(e.error?.message || e)); self.__map = map;
}
const j = await (await fetch('places.json')).json(); sealed = j.sealed || ''; await syncOwn(); tabs(); setPlaces(j);
let swOk = false;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.onmessage = async e => { if (e.data?.places) { sealed = e.data.places.sealed || sealed; await syncOwn(); if (mode && trips.length) ti = Math.min(ti, trips.length - 1); setPlaces(e.data.places); toast('Места обновлены'); } };
  try { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; swOk = true; } catch (e) { console.error(e); }
}
try { await setCity(city); if (!map) throw Error('no map'); for (const c in CITIES) if (c !== city) await loadPack(c, true); if ('caches' in self) (await caches.open('pack-1')).delete('guangzhou.pack'); navigator.storage?.persist?.(); if (swOk) { status('Готово, работает без интернета'); setTimeout(() => status(''), 5000); } else status('Офлайн не сохранился. Закрой и открой ещё раз с интернетом'); }
catch (e) { console.error(e); status(map ? 'Не все города сохранились. Открой ещё раз с интернетом' : 'Карта не загрузилась, список работает. Открой снова с интернетом'); }
