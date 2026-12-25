import * as ml from './lib/maplibre-gl.mjs';
import { layers, namedFlavor } from './lib/basemaps.js';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const CATS = { shop: ['Покупки', '🛍️'], food: ['Еда', '🍜'], museum: ['Музеи', '🏛️'], view: ['Виды', '🌆'] };
let places = [], cat = '', open = null, me = null, map = null, pins = {};
let marks = {}; try { marks = JSON.parse(localStorage.marks || '{}'); } catch {}
const status = t => { $('#status').textContent = t; };
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 1800); };
async function copy(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }
  toast('Скопировано');
}
const dist = p => { if (!me) return null; const r = Math.PI / 180, a = Math.sin((p.lat - me[1]) * r / 2) ** 2 + Math.cos(me[1] * r) * Math.cos(p.lat * r) * Math.sin((p.lng - me[0]) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
const km = d => d == null ? '' : d < 1 ? Math.round(d * 1000) + ' м' : d.toFixed(1) + ' км';
const size = s => { $('#sheet').className = s; };
function list() {
  open = null; paint();
  const used = Object.keys(CATS).filter(c => places.some(p => p.cat === c));
  const ps = places.filter(p => !cat || p.cat === cat).sort((a, b) => (dist(a) ?? 0) - (dist(b) ?? 0));
  $('#body').innerHTML = `<div class="chips"><button data-cat="" aria-pressed="${!cat}">Все</button>${used.map(c => `<button data-cat="${c}" aria-pressed="${cat === c}">${CATS[c][1]} ${CATS[c][0]}</button>`).join('')}</div>` +
    ps.map(p => `<button class="row" data-id="${esc(p.id)}" style="--c:var(--${p.cat})"><span class="dot">${esc(p.emoji || CATS[p.cat][1])}</span><span><b>${esc(p.name)}</b><small>${marks[p.id] === 'been' ? 'Были' : marks[p.id] === 'want' ? 'Хочу' : esc(p.zh)}</small></span><em>${km(dist(p))}</em></button>`).join('');
}
function card(id, fly = true) {
  const p = places.find(x => x.id === id); if (!p) return list();
  open = id; paint(); size('mid');
  if (fly && map) map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14), padding: innerWidth < 800 ? { bottom: innerHeight * .32 } : {} });
  const amap = `https://uri.amap.com/search?keyword=${encodeURIComponent(p.search || p.zh)}&city=440100&callnative=1`;
  const f = (t, v) => v ? `<dt>${t}</dt><dd>${esc(v)}</dd>` : '';
  $('#body').innerHTML = `<button class="back" data-back>‹ Все места</button><h1>${esc(p.emoji || CATS[p.cat][1])} ${esc(p.name)}</h1><p class="zh" lang="zh-CN">${esc(p.zh)}</p><div>${esc(p.about)}</div>
  <h2>Адрес</h2><div class="addr" lang="zh-CN">${esc(p.address)}</div>
  <div class="acts"><button class="btn main" data-copy="${esc(p.address)}">Скопировать адрес</button><a class="btn" href="${esc(amap)}" target="_blank" rel="noopener">Открыть в Amap</a>
  <button class="btn" data-mark="want" aria-pressed="${marks[id] === 'want'}">Хочу</button><button class="btn" data-mark="been" aria-pressed="${marks[id] === 'been'}">Были</button></div>
  ${p.approx ? '<small>Точка на карте примерная, маршрут строй в Amap.</small>' : ''}
  ${p.phrases?.length ? `<h2>Показать на экране</h2>${p.phrases.map((q, i) => `<button class="ph" data-ph="${i}"><b>${esc(q.label)}</b><span>${esc(q.ru)}</span></button>`).join('')}` : ''}
  <h2>Как и когда</h2><dl>${f('Метро', p.metro)}${f('Часы', p.hours)}${f('Цена', p.price)}${f('Где купить', p.buy)}</dl>
  ${p.tips?.length ? `<h2>Советы</h2><ul>${p.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
  ${p.check?.length ? `<div class="check"><b>Проверить заранее</b><ul>${p.check.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
  ${p.sources?.length ? `<h2>Откуда это</h2><div class="src">${p.sources.map(s => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join('<br>')}</div>` : ''}`;
  $('#body').scrollTop = 0;
}
function paint() { for (const id in pins) { pins[id].firstChild.classList.toggle('on', id === open); const p = places.find(x => x.id === id); pins[id].hidden = !!(cat && p?.cat !== cat); } }
$('#body').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, p = places.find(x => x.id === open);
  if ('cat' in d) { cat = d.cat; list(); } else if (d.id) card(d.id); else if ('back' in d) { size(''); list(); } else if (d.copy) copy(d.copy);
  else if (d.mark) { marks[open] = marks[open] === d.mark ? undefined : d.mark; try { localStorage.marks = JSON.stringify(marks); } catch {} b.parentNode.querySelectorAll('[data-mark]').forEach(x => x.setAttribute('aria-pressed', marks[open] === x.dataset.mark)); }
  else if (d.ph) { const q = p.phrases[d.ph]; $('#showzh').textContent = q.zh; $('#showru').textContent = q.ru; $('#show').hidden = false; $('#showx').focus(); }
};
$('#showx').onclick = () => { $('#show').hidden = true; }; $('#showc').onclick = () => copy($('#showzh').textContent);
addEventListener('keydown', e => { if (e.key === 'Escape') $('#show').hidden = true; });
$('#grip').onclick = () => { const s = $('#sheet').className; size(s === '' ? 'mid' : s === 'mid' ? 'full' : ''); };
let meMark;
$('#locate').onclick = () => {
  if (!navigator.geolocation) return toast('Геолокация недоступна');
  toast('Ищу тебя…');
  navigator.geolocation.getCurrentPosition(g => {
    me = [g.coords.longitude, g.coords.latitude];
    if (map) { meMark ||= new ml.Marker({ color: '#2f74b5', scale: .8 }).setLngLat(me).addTo(map); meMark.setLngLat(me); if (me[0] > 113.05 && me[0] < 113.6 && me[1] > 22.95 && me[1] < 23.42) map.easeTo({ center: me, zoom: 14 }); else toast('Ты пока не в Гуанчжоу'); }
    if (!open) list();
  }, () => toast('Разреши доступ к геолокации'), { enableHighAccuracy: true, timeout: 15000 });
};
function setPlaces(j) {
  places = j.places; for (const id in pins) { pins[id].marker.remove(); delete pins[id]; }
  if (map) for (const p of places) { const e = document.createElement('div'); e.innerHTML = `<div class="pin" style="--c:var(--${p.cat})">${esc(p.emoji || CATS[p.cat][1])}</div><span class="lbl">${esc(p.name)}</span>`; e.className = 'mk'; e.setAttribute('role', 'button'); e.setAttribute('aria-label', p.name); e.onclick = v => { v.stopPropagation(); card(p.id); }; pins[p.id] = e; e.marker = new ml.Marker({ element: e, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map); }
  open ? card(open, false) : list();
}
// The map file is one blob: [index length][index][gzipped tiles]
async function loadPack() {
  const url = 'guangzhou.pack', cache = 'caches' in self ? await caches.open('pack-1') : null;
  let r = cache && await cache.match(url);
  if (!r) {
    r = await fetch(url); if (!r.ok) throw Error('map ' + r.status);
    const total = 15.1e6, rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; status(`Сохраняю карту: ${Math.min(99, Math.round(got / total * 100))}%`); }
    r = new Response(new Blob(parts)); if (cache) await cache.put(url, r.clone());
  }
  const buf = await r.arrayBuffer(), n = new DataView(buf).getUint32(0, true), idx = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  ml.addProtocol('pack', async q => {
    const t = idx[q.url.slice(7)]; if (!t) return { data: new ArrayBuffer(0) };
    return { data: await new Response(new Blob([new Uint8Array(buf, 4 + n + t[0], t[1])]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() };
  });
}
function makeMap() {
  const ls = layers('gz', namedFlavor('light'), { lang: 'zh-Hans' }).filter(l => l.type !== 'symbol' || !l.layout?.['icon-image'] || l.layout['text-field']);
  for (const l of ls) if (l.layout) for (const k in l.layout) if (k.startsWith('icon-')) delete l.layout[k];
  map = new ml.Map({ container: 'map', attributionControl: { compact: true }, center: [113.29, 23.19], zoom: 9.6, minZoom: 8, maxZoom: 18, dragRotate: false, pitchWithRotate: false,
    maxBounds: [[112.8, 22.75], [113.85, 23.62]],
    style: { version: 8, sources: { gz: { type: 'vector', tiles: ['pack://{z}/{x}/{y}'], minzoom: 0, maxzoom: 14, attribution: '© OpenStreetMap, Protomaps' } }, layers: ls } });
  map.touchZoomRotate.disableRotation(); const near = () => $('#map').classList.toggle('near', map.getZoom() >= 11.5); map.on('zoom', near); near(); map.on('error', e => console.error(e.error?.message || e)); self.__map = map;
}
const j = await (await fetch('places.json')).json(); setPlaces(j);
let swOk = false;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.onmessage = e => { if (e.data?.places) { setPlaces(e.data.places); toast('Места обновлены'); } };
  try { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; swOk = true; } catch (e) { console.error(e); }
}
try { await loadPack(); makeMap(); setPlaces(j); navigator.storage?.persist?.(); if (swOk) { status('Готово, работает без интернета'); setTimeout(() => status(''), 5000); } else status('Офлайн не сохранился. Закрой и открой ещё раз с интернетом'); }
catch (e) { console.error(e); status('Карта не загрузилась, список работает. Открой снова с интернетом'); }
