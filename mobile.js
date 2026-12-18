'use strict';
/* 手机层（≤760px）：底部标签栏、底部弹层、全屏地图 + 可滑动站点卡片、返回键支持、震动反馈、电话链接。
   依赖 app.js 的全局变量：trip, routes, map, markers, selected, selectDay, hot, driving, duration,
   shortDate, esc, emoji, vtag, hasRead, readBody, programmaticUntil, ganttDay, renderGanttDay, extraLayer, motion, desktop。 */
(() => {
const mq = matchMedia('(max-width:760px)');
const isM = () => mq.matches;
const vib = (ms = 8) => { try { navigator.vibrate?.(ms); } catch {} };
const pad = n => String(n).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/* ---------- 电话号码 → tel: 链接 ---------- */
const TEL_RE = /(?:\+?1[\s.-])?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}/g;
function telHref(m) { let d = m.replace(/[^\d]/g, ''); if (d.length === 10) d = '1' + d; return 'tel:+' + d; }
function phonesIn(str) { return [...new Set(String(str || '').match(TEL_RE) || [])].map(x => x.trim()); }
function telHTML(str) { return esc(str).replace(TEL_RE, m => `<a class="tel-auto" href="${telHref(m)}">${m}</a>`); }
const SKIP = new Set(['A', 'BUTTON', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION']);
function telify(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      for (let p = n.parentElement; p && p !== root.parentElement; p = p.parentElement) if (SKIP.has(p.tagName)) return NodeFilter.FILTER_REJECT;
      TEL_RE.lastIndex = 0; return TEL_RE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  nodes.forEach(n => {
    const span = document.createElement('span'); span.innerHTML = telHTML(n.nodeValue);
    n.replaceWith(...span.childNodes);
  });
}

/* ---------- 历史记录层（安卓返回键 / iOS 侧滑返回先关弹层） ---------- */
const layers = []; let popping = false;
function pushLayer(id, close) { layers.push({ id, close }); history.pushState({ ncLayer: layers.length }, ''); }
function popLayer() { if (layers.length) history.back(); }
addEventListener('popstate', () => { const l = layers.pop(); if (l) { popping = true; l.close(); popping = false; } });
function topIs(id) { return layers.at(-1)?.id === id; }

/* ---------- 数据 ---------- */
function allKeys() { return trip.days.flatMap(d => d.stops.map((_, i) => `${d.date}:${i}`)); }
function getStop(key) {
  if (key.startsWith('extra:')) return { s: trip.extras[+key.split(':')[1]], extra: true };
  const [date, i] = key.split(':'); const d = trip.days.find(x => x.date === date);
  return { s: d.stops[+i], d, i: +i };
}
const gmaps = s => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;

/* ---------- 固定界面 ---------- */
function build() {
  const tab = document.createElement('nav');
  tab.id = 'tabbar'; tab.className = 'tabbar'; tab.setAttribute('aria-label', '快速导航');
  tab.innerHTML = `
    <button type="button" data-go="#todo-section"><span>✅</span><b>待办</b></button>
    <button type="button" data-go="map"><span>🗺️</span><b>地图</b></button>
    <button type="button" data-go="days"><span>📅</span><b>行程</b></button>
    <button type="button" data-go="#dashboard-section"><span>📊</span><b>总览</b></button>
    <button type="button" data-go="more"><span>☰</span><b>更多</b></button>`;
  document.body.appendChild(tab);

  const back = document.createElement('div'); back.id = 'sheet-backdrop'; document.body.appendChild(back);
  const sheet = document.createElement('section');
  sheet.id = 'sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', '详情');
  sheet.innerHTML = '<div class="sheet-grip" aria-hidden="true"></div><div id="sheet-body"></div>';
  document.body.appendChild(sheet);

  document.querySelector('.map-shell').insertAdjacentHTML('beforeend', `
    <button type="button" class="map-expand" id="map-expand">⤢ 全屏地图</button>
    <button type="button" class="map-full-close" id="map-full-close" aria-label="关闭全屏地图">×</button>
    <div class="map-daystrip" id="map-daystrip"></div>
    <div class="map-carousel" id="map-carousel"></div>`);

  const hint = '<p class="swipe-hint">← 左右滑动查看 →</p>';
  document.querySelector('#gantt-phase').insertAdjacentHTML('beforebegin', hint);
  document.querySelector('#gantt-day').insertAdjacentHTML('beforebegin', hint);
}

/* ---------- 底部弹层 ---------- */
const sheetEl = () => $('sheet');
function openSheet(html, kind) {
  const sh = sheetEl();
  $('sheet-body').innerHTML = html; sh.dataset.kind = kind; sh.scrollTop = 0;
  if (!topIs('sheet')) {
    sh.classList.add('open'); $('sheet-backdrop').classList.add('open'); document.documentElement.classList.add('locked');
    pushLayer('sheet', () => {
      sh.classList.remove('open'); sh.style.transform = ''; $('sheet-backdrop').classList.remove('open');
      if (!document.querySelector('.map-shell.full')) document.documentElement.classList.remove('locked');
    });
  }
  vib();
}

/* 站点详情 */
function stopSheet(key) {
  const { s, d, i, extra } = getStop(key);
  let pos = '', pager;
  const pg = (prev, next) => `<div class="sh-pager"><button type="button" data-sh-go="${prev}" ${prev ? '' : 'disabled'}>‹ 上一站</button><button type="button" data-sh-go="${next}" ${next ? '' : 'disabled'}>下一站 ›</button></div>`;
  if (!extra) {
    const keys = allKeys(), k = keys.indexOf(key);
    pos = `<p class="sh-day" style="--c:${d.color}"><b>${shortDate(d.date)} ${esc(d.dow)}</b> · ${esc(d.short || d.title)}<span>第 ${i + 1}/${d.stops.length} 站</span></p>`;
    pager = pg(keys[k - 1] || '', keys[k + 1] || '');
  } else {
    const n = trip.extras.length, j = +key.split(':')[1];
    pos = `<p class="sh-day" style="--c:#4d5656"><b>备选地点</b><span>${j + 1}/${n}</span></p>`;
    pager = pg(j ? 'extra:' + (j - 1) : '', j < n - 1 ? 'extra:' + (j + 1) : '');
  }
  const tels = phonesIn(s.note);
  const html = `${pos}
    <p class="stop-time">${esc(s.time || '备选')} · ${emoji[s.cat] || '📍'}</p>
    <h3 class="sh-title">${esc(s.name)}</h3>
    <p class="sh-note">${telHTML(s.note)}</p>
    ${vtag(s) ? `<p class="sh-v">${vtag(s)}</p>` : ''}
    ${(s.tags || []).length ? `<div class="tags">${s.tags.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}
    ${tels.length ? `<div class="sh-tels">${tels.map(p => `<a class="btn" href="${telHref(p)}">📞 ${esc(p)}</a>`).join('')}</div>` : ''}
    <div class="sh-actions">
      <a class="btn primary" href="${gmaps(s)}" target="_blank" rel="noopener noreferrer">🧭 导航去这里</a>
      <button type="button" class="btn" data-sh-map="${key}">🗺️ 在地图上看</button>
    </div>
    ${hasRead(s) ? `<section class="sh-read"><h4>📖 阅读：底蕴和看点</h4>${readBody(s)}</section>` : ''}${pager}
    <p class="sh-hint muted small">左右滑动换站 · 下拉关闭</p>`;
  openSheet(html, 'stop');
  if (!extra) { $$('.stop-button.hot').forEach(b => b.classList.remove('hot')); document.querySelector(`.stop-button[data-stop="${key}"]`)?.classList.add('hot'); }
}

/* “更多”：所有栏目 + 每天 */
function moreSheet() {
  const items = $$('#nav-list > li').map(li => {
    const c = li.cloneNode(true); const a = c.querySelector('a');
    if (a?.dataset.navday === TODAY) a.insertAdjacentHTML('beforeend', ' <em class="today-tag">今天</em>');
    return c.outerHTML;
  }).join('');
  openSheet(`<div class="nav-title">跳到</div><ol class="sheet-nav">${items}</ol>`, 'nav');
}

/* ---------- 全屏地图 ---------- */
const shell = () => document.querySelector('.map-shell');
const isFull = () => !!shell()?.classList.contains('full');
function openMap(key) {
  if (!map) { $('map-status').textContent = '地图没载入（可能没信号），行程文字仍可用。'; return; }
  const sh = shell();
  if (!sh.classList.contains('full')) {
    sh.classList.add('full'); document.documentElement.classList.add('locked');
    map.dragging.enable(); map.touchZoom.enable();
    pushLayer('map', closeMapNow);
    renderStrip(); renderCarousel();
    setTimeout(() => { map.invalidateSize(); if (!key) selectDay(selected, false, true); }, 60);
  }
  if (key) setTimeout(() => focusKey(key, true), 140);
  vib();
}
function closeMapNow() {
  shell().classList.remove('full');
  if (!topIs('sheet')) document.documentElement.classList.remove('locked');
  if (hotKey) { hot(hotKey, false); hotKey = null; }
  if (isM() && L.Browser.mobile) map.dragging.disable();
  setTimeout(() => { map.invalidateSize(); selectDay(selected, false, true); }, 60);
}
function renderStrip() {
  const box = $('map-daystrip');
  box.innerHTML = `<button type="button" data-strip="all" aria-pressed="${selected === 'all'}">全部</button>` +
    trip.days.map(d => `<button type="button" data-strip="${d.date}" style="--c:${d.color}" aria-pressed="${selected === d.date}">${shortDate(d.date)} ${esc(d.dow)}${d.date === TODAY ? ' · 今天' : ''}</button>`).join('');
  centerIn(box, box.querySelector('[aria-pressed=true]'));
}
let carIO, flyT, hotKey = null;
function renderCarousel() {
  const car = $('map-carousel');
  if (selected === 'all') {
    car.innerHTML = trip.days.map(d => { const dr = driving(d.date); return `<article class="car-card day" data-car-day="${d.date}" style="--c:${d.color}"><b>${shortDate(d.date)} ${esc(d.dow)}${d.date === TODAY ? ' · 今天' : ''}</b><h4>${esc(d.title)}</h4><p>🚗 ${dr.km} 公里 · ${duration(dr.min)} · 📍 ${d.stops.length} 站 · 点一下看这天</p></article>`; }).join('');
  } else {
    const d = trip.days.find(x => x.date === selected);
    car.innerHTML = d.stops.map((s, i) => `<article class="car-card" data-car="${d.date}:${i}" style="--c:${d.color}"><span class="car-ico">${emoji[s.cat] || '📍'}<i>${i + 1}</i></span><div><span class="stop-time">${esc(s.time)}</span><h4>${esc(s.name)}</h4><p>${esc(s.note)}</p></div></article>`).join('');
  }
  car.scrollLeft = 0;
  carIO?.disconnect();
  carIO = new IntersectionObserver(es => {
    const v = es.find(e => e.isIntersecting); if (!v || !isFull()) return;
    $$('.car-card.on').forEach(c => c.classList.remove('on')); v.target.classList.add('on');
    clearTimeout(flyT); flyT = setTimeout(() => { if (v.target.dataset.car) focusKey(v.target.dataset.car, false); }, 160);
  }, { root: car, threshold: .7 });
  $$('.car-card', car).forEach(c => carIO.observe(c));
}
function focusKey(key, scrollCard) {
  const m = markers.get(key); if (!m) return;
  if (hotKey) hot(hotKey, false); hot(key, true); hotKey = key;
  const car = $('map-carousel'), z = Math.max(map.getZoom(), 13);
  // 把站点放在卡片上方的可见区域中间
  const off = isFull() ? (car.offsetHeight / 2 + 10) : 0;
  const p = map.project(m.getLatLng(), z).add([0, off]);
  map.flyTo(map.unproject(p, z), z, { duration: motion ? .6 : 0 });
  if (scrollCard) {
    const c = car.querySelector(`[data-car="${key}"]`);
    if (c) { $$('.car-card.on').forEach(x => x.classList.remove('on')); c.classList.add('on'); car.scrollTo({ left: c.offsetLeft - (car.clientWidth - c.offsetWidth) / 2, behavior: motion ? 'smooth' : 'auto' }); }
  }
}
function centerIn(box, el) { if (box && el) box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: motion ? 'smooth' : 'auto' }); }

/* ---------- app.js 的钩子 ---------- */
let todaySelected = false;
const tripHasToday = () => trip.days.some(d => d.date === TODAY);
function selectToday(fit) {
  if (!isM() || todaySelected || !tripHasToday()) return;
  selectDay(TODAY, false, fit);   // 只选中，不抢滚动
  const gi = trip.days.findIndex(d => d.date === TODAY);
  if (gi >= 0 && typeof renderGanttDay === 'function') { ganttDay = gi; renderGanttDay(); }
  if (map) todaySelected = true;
}
window.onDaySelected = date => {
  if (!isM()) return;
  const ds = $('day-selector');
  centerIn(ds, ds.querySelector(`[data-day="${date}"]`));
  if (isFull()) { renderStrip(); renderCarousel(); }
};
window.onMarkerClick = key => {
  if (!isM()) return;
  if (isFull()) { map.closePopup(); focusKey(key, true); }
};
window.onMapReady = () => {
  map.on('click', () => { if (isM() && !isFull()) openMap(); });
  map.on('popupopen', e => telify(e.popup.getElement()));
  selectToday(true);
  if (isFull()) { map.dragging.enable(); renderStrip(); renderCarousel(); }
};
window.onRendered = () => {
  const pill = document.querySelector(`#day-selector [data-day="${TODAY}"]`);
  if (pill) { pill.classList.add('today'); pill.dataset.today = '今天'; }
  // 站点列表：备注里的电话做成可点的按钮（按钮里不能嵌链接）
  trip.days.forEach(d => d.stops.forEach((s, i) => {
    const tels = phonesIn(s.note); if (!tels.length) return;
    const box = document.querySelector(`.stop-button[data-stop="${d.date}:${i}"]`)?.parentElement.querySelector('.stop-links');
    if (box && !box.querySelector('.tel-chip')) box.insertAdjacentHTML('beforeend', tels.map(p => `<a class="tel-chip" href="${telHref(p)}">📞 ${esc(p)}</a>`).join(''));
  }));
  telify(document.querySelector('main')); telify(document.querySelector('footer'));
  initDaySpy();
  selectToday(false);
};
let daySpy;
function initDaySpy() {
  daySpy?.disconnect();
  daySpy = new IntersectionObserver(es => {
    if (!isM() || Date.now() < programmaticUntil || isFull()) return;
    const v = es.filter(x => x.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (v && v.target.dataset.date !== selected) selectDay(v.target.dataset.date, false, false);
  }, { rootMargin: '-30% 0px -60% 0px' });
  $$('.day-card').forEach(c => daySpy.observe(c));
}

/* ---------- 手势 ---------- */
function swipe(el, { onStart, onMove, onEnd, canStart = () => true }) {
  let x0, y0, axis = null, active = false;
  el.addEventListener('touchstart', e => { if (e.touches.length !== 1 || !canStart(e)) return; active = true; axis = null; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; onStart?.(); }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!active) return; const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (!axis && Math.hypot(dx, dy) > 10) axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (axis) onMove?.(axis, dx, dy, e);
  }, { passive: true });
  el.addEventListener('touchend', e => { if (!active) return; active = false; const t0 = e.changedTouches[0]; onEnd?.(axis, t0.clientX - x0, t0.clientY - y0); });
  el.addEventListener('touchcancel', () => { active = false; onEnd?.(null, 0, 0); });
}

/* ---------- 事件 ---------- */
function bind() {
  mq.addEventListener('change', () => { if (!isM()) { if (isFull()) popLayer(); if (topIs('sheet')) popLayer(); } });

  $('tabbar').addEventListener('click', e => {
    const b = e.target.closest('[data-go]'); if (!b) return; vib();
    const g = b.dataset.go;
    if (g === 'map') return openMap();
    if (g === 'more') return moreSheet();
    if (g === 'days') {
      if (tripHasToday()) return selectDay(TODAY, true, false);
      return $('timeline').scrollIntoView({ behavior: motion ? 'smooth' : 'auto', block: 'start' });
    }
    document.querySelector(g)?.scrollIntoView({ behavior: motion ? 'smooth' : 'auto', block: 'start' });
  });

  $('sheet-backdrop').addEventListener('click', popLayer);
  $('sheet').addEventListener('click', e => {
    const go = e.target.closest('[data-sh-go]');
    if (go) { if (go.dataset.shGo) stopSheet(go.dataset.shGo); return; }
    const mp = e.target.closest('[data-sh-map]');
    if (mp) {
      const key = mp.dataset.shMap; popLayer();
      setTimeout(() => {
        if (key.startsWith('extra:')) {
          $('extras-toggle').checked = true; extraLayer.addTo(map); openMap();
          setTimeout(() => { const m = markers.get(key); map.flyTo(m.getLatLng(), 14, { duration: motion ? .6 : 0 }); m.openPopup(); }, 200);
        } else { selectDay(key.split(':')[0], false, false); openMap(key); }
      }, 80);
      return;
    }
    const a = e.target.closest('.sheet-nav a');
    if (a) {
      e.preventDefault(); popLayer();
      setTimeout(() => { if (a.dataset.navday) selectDay(a.dataset.navday, true, false); else document.querySelector(a.hash)?.scrollIntoView({ behavior: motion ? 'smooth' : 'auto' }); }, 90);
    }
  });
  // 下拉关闭；左右滑换站
  const sh = $('sheet');
  swipe(sh, {
    canStart: () => sh.scrollTop <= 0,
    onMove: (axis, dx, dy) => { if (axis === 'y' && dy > 0) { sh.style.transition = 'none'; sh.style.transform = `translateY(${dy}px)`; } },
    onEnd: (axis, dx, dy) => {
      sh.style.transition = ''; sh.style.transform = '';
      if (axis === 'y' && dy > 90) popLayer();
      else if (axis === 'x' && Math.abs(dx) > 60 && sh.dataset.kind === 'stop') {
        const b = sh.querySelectorAll('[data-sh-go]')[dx < 0 ? 1 : 0];
        if (b && b.dataset.shGo) stopSheet(b.dataset.shGo);
      }
    }
  });

  // 全屏地图
  $('map-expand').addEventListener('click', e => { e.stopPropagation(); openMap(); });
  $('map-full-close').addEventListener('click', e => { e.stopPropagation(); popLayer(); });
  $('map-daystrip').addEventListener('click', e => { const b = e.target.closest('[data-strip]'); if (b) { vib(); selectDay(b.dataset.strip, false, true); } });
  $('map-carousel').addEventListener('click', e => {
    const c = e.target.closest('.car-card'); if (!c) return;
    if (c.dataset.carDay) { vib(); selectDay(c.dataset.carDay, false, true); }
    else if (c.classList.contains('on')) stopSheet(c.dataset.car);
    else focusKey(c.dataset.car, true);
  });

  // 待办：震动反馈
  $('todo').addEventListener('change', e => { if (e.target.matches('[data-todo]')) vib(e.target.checked ? [12, 40, 12] : 8); });

  // 顶栏自动隐藏 + 底栏高亮跟随滚动
  let lastY = scrollY, ticking = false;
  const SPY = [['#todo-section', 0], ['#dashboard-section', 3], ['.map-column', 1], ['#timeline', 2], ['#changes-section', 4]];
  addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false; const y = scrollY;
      if (isM() && !document.documentElement.classList.contains('locked')) {
        if (y > lastY + 6 && y > 160) document.body.classList.add('tb-hide');
        else if (y < lastY - 6 || y < 60) document.body.classList.remove('tb-hide');
        const probe = innerHeight * .35; let cur = null;
        for (const [sel, i] of SPY) { const el = document.querySelector(sel); if (el && el.getBoundingClientRect().top < probe) cur = i; }
        $$('#tabbar button').forEach((b, i) => b.classList.toggle('on', i === cur));
      }
      lastY = y;
    });
  }, { passive: true });
}

window.Mobile = { stopSheet, openMap, moreSheet, telify };
build(); bind();

/* 离线缓存（山里没信号时还能看行程）——只在 https 上注册 */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
