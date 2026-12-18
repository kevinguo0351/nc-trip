'use strict';
/* NC mountains + Triangle trip · adapted from the Florida trip dashboard (Chinese only, data-driven) */
const $ = id => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const emoji = {food:'🍽️', sight:'📷', park:'🌲', shop:'🛍️', hotel:'🛏️', transport:'✈️', spa:'♨️'};
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shortDate = d => d.slice(5).replace('-', '/');
const palette = ['#c0392b','#d68910','#1f7a8c','#8e44ad','#2e8b57','#b9770e','#2c3e91','#4d5656'];
const PCOL = {Toby:'#c0392b',Kevin:'#1f7a8c',Jasik:'#8e44ad','全员':'#2e8b57'}; // 全员 = 三个人一起
const CAT = {lodging:['住宿','#1f7a8c'],transport:['交通','#d68910'],tickets:['门票活动','#8e44ad'],food:['餐饮','#2e8b57']};
const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const desktop = () => window.matchMedia('(min-width:761px)').matches;
const SUNSET = 17.25; // 约 17:15（估计）
const TODO_KEY = 'nc-trip-todo-v2', TODO_KEY_V1 = 'nc-trip-todo-v1'; // v2 = {id: bool}；v1 = {任务文字: bool}，只读不改
const CN_NUM = ['零','一','两','三','四','五','六','七','八','九','十'];
const headcount = () => trip.people.length; // 人数只看 trip.people
const hcText = () => (CN_NUM[headcount()]||headcount()) + '人';

let trip, routes, map, extraLayer, selected = 'all', ganttDay = 0, programmaticUntil = 0, checked = {};
const dayLayers = new Map(), markers = new Map();
const sum = a => a.reduce((x,y)=>x+y,0);

/* ---------- helpers ---------- */
function vtag(s){ if(!s.v) return ''; const ok=s.v==='ok'; const label=ok?`已核实${s.vd?' '+shortDate(s.vd):''}`:'估计'; return s.src ? `<a class="vtag ${ok?'ok':'est'}" href="${esc(s.src)}" target="_blank" rel="noopener noreferrer">${label} · 来源↗</a>` : `<span class="vtag est">${label}</span>`; }
function navLink(s){ return `<a class="navigation-link" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}" target="_blank" rel="noopener noreferrer">Google 地图导航 ↗</a>`; }
function popup(s){ return `<div class="popup"><p class="stop-time">${esc(s.time||'备选')} · ${emoji[s.cat]||'📍'}</p><h3>${esc(s.name)}</h3><p>${esc(s.note)}</p>${readTeaser(s)}<p>${vtag(s)}</p>${navLink(s)}</div>`; }
/* 📖 阅读：底蕴 + 看点 + 来源 */
function hasRead(s){ return !!(s&&s.read&&s.read.story); }
function srcHost(u){ try{ return new URL(u).hostname.replace(/^www\./,''); }catch(e){ return '来源'; } }
function readBody(s){ const r=s.read; return `<div class="read-body"><p class="read-h">底蕴</p><p class="read-story">${esc(r.story)}</p>${(r.see||[]).length?`<p class="read-h">看点</p><ul class="read-see">${r.see.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}${(r.src||[]).length?`<p class="read-src">来源：${r.src.map(u=>`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(srcHost(u))}↗</a>`).join(' · ')}</p>`:''}</div>`; }
function readDetails(s,cls=''){ return hasRead(s) ? `<details class="read ${cls}"><summary>📖 阅读：底蕴和看点</summary>${readBody(s)}</details>` : ''; }
function readTeaser(s){ if(!hasRead(s)) return ''; const t=s.read.story; return `<p class="read-teaser"><b>📖 阅读</b> ${esc(t.length>60?t.slice(0,60)+'…':t)}</p>`; }
function driving(date){ const f=routes.features.filter(r=>r.properties.date===date); return {km:sum(f.map(r=>r.properties.km)),min:sum(f.map(r=>r.properties.min))}; }
function duration(m){ const h=Math.floor(m/60), r=m%60; return `${h?h+' 小时 ':''}${r?r+' 分钟':''}`.trim() || '0 分钟'; }
function toast(msg){ const el=$('toast'); el.textContent=msg; el.classList.add('show'); clearTimeout(toast._t); toast._t=setTimeout(()=>el.classList.remove('show'),2200); }
function parseHM(s){ const m=/^(\d{1,2}):(\d{2})/.exec(s||''); return m ? +m[1]+ +m[2]/60 : null; }
const L_ = a => `<ul>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`;

/* ---------- nav ---------- */
const SECS=[['todo-section','待办'],['dashboard-section','总览'],['gantt-section','甘特图'],['journey','行程地图'],['reading-section','阅读'],['changes-section','改动'],['phones-section','电话'],['team-section','分工'],['extras-section','备选'],['packing-section','打包'],['budget-section','预算'],['tips-section','注意']];
function renderNav(){
 document.querySelector('.section-nav').innerHTML = SECS.map(([id,k])=>`<a href="#${id}">${k}</a>`).join('');
 const dayItems = trip.days.map(d=>`<li class="sub"><a href="#day-${d.date}" data-navday="${d.date}"><i style="background:${d.color}"></i>${shortDate(d.date)} ${esc(d.dow)}</a></li>`).join('');
 $('nav-list').innerHTML = SECS.map(([id,k])=>`<li><a href="#${id}">${k}</a></li>${id==='journey'?dayItems:''}`).join('');
 initSectionSpy();
}

/* ---------- render ---------- */
function render(){
 document.title = trip.title;
 $('title').innerHTML = esc(trip.title).replace(/12\/18–12\/25/,'<span class="nowrap">12/18–12/25</span>');
 $('subtitle').innerHTML = trip.subtitle.split(' → ').map((c,i)=>`<span class="route-segment">${i?' → ':''}${esc(c)}</span>`).join(' ');
 $('dates').textContent = `${trip.dates} · ${headcount()} 人`;
 $('assume').textContent = trip.assume;
 $('updated-top').textContent = '更新 ' + trip.updated;
 $('updated').textContent = trip.updated; $('updated').setAttribute('datetime', trip.updated);
 $$('.headcount').forEach(el=>el.textContent=headcount());
 $('people').innerHTML = trip.people.map(([n,note])=>`<div class="person" style="--c:${PCOL[n]}"><span class="avatar">${esc(n[0])}</span><span><strong>${esc(n)}</strong>${esc(note)}</span></div>`).join('');
 const count = sum(trip.days.map(d=>d.stops.length));
 $('day-count').textContent = `${trip.days.length} 天 · ${count} 站`;
 $('legend-items').innerHTML = trip.days.map(d=>`<button type="button" class="legend-chip" data-day="${d.date}"><i style="background:${d.color}"></i>${shortDate(d.date)} ${esc(d.dow)}</button>`).join('');
 $('map-legend').open = desktop();
 $('day-selector').innerHTML = `<button class="day-pill" type="button" data-day="all" aria-pressed="true">全部</button>` + trip.days.map(d=>`<button class="day-pill" type="button" style="--day-color:${d.color}" data-day="${d.date}" aria-pressed="false">${shortDate(d.date)} ${esc(d.dow)}</button>`).join('');
 $('days').innerHTML = trip.days.map(d=>{ const dr=driving(d.date);
  return `<article class="day-card" id="day-${d.date}" data-date="${d.date}" style="--day-color:${d.color}"><p class="day-date">${shortDate(d.date)} · ${esc(d.dow)}</p><h3>${esc(d.title)}</h3><div class="day-meta">🛏️ ${esc(d.sleep)}<br>🚗 约 ${dr.km} 公里 · 纯开车约 ${duration(dr.min)}（估算）</div><div class="badges">${d.notes.map(n=>`<span class="badge">${esc(n)}</span>`).join('')}</div><ol class="stops">${d.stops.map((s,i)=>`<li><span class="stop-dot">${i+1}</span><div class="stop-row"><button class="stop-button" type="button" data-stop="${d.date}:${i}"><span><span class="stop-time">${esc(s.time)} · ${emoji[s.cat]||'📍'}</span><span class="stop-name">${esc(s.name)}</span><span class="stop-note">${esc(s.note)}</span></span></button><div class="stop-links">${vtag(s)}</div>${readDetails(s)}</div></li>`).join('')}</ol>${d.alt?`<details open><summary>备选方案（下雨 / 结冰 / 关闭）</summary><p>${esc(d.alt)}</p></details>`:''}</article>`; }).join('');
 $('extras').innerHTML = trip.extras.map((s,i)=>`<article class="extra-card" id="extra-${s.id}" data-extra-card="${i}"><h3>${emoji[s.cat]||'📍'} ${esc(s.name)}</h3><p>${esc(s.note)}</p><div class="tags">${(s.tags||[]).map(x=>`<span class="tag">${esc(x)}</span>`).join('')}</div>${readDetails(s)}<button type="button" data-extra="${i}">在地图查看 ↗</button></article>`).join('');
 const rd = trip.days.map(d=>({d,list:d.stops.map((s,i)=>({s,i})).filter(x=>hasRead(x.s))})).filter(x=>x.list.length);
 const rx = trip.extras.map((s,i)=>({s,i})).filter(x=>hasRead(x.s));
 $('reading-count').textContent = `${sum(rd.map(x=>x.list.length))+rx.length} 处`;
 $('reading').innerHTML = rd.map(({d,list})=>`<div class="read-day" style="--day-color:${d.color}"><h3><a href="#day-${d.date}">${shortDate(d.date)} ${esc(d.dow)}</a> · ${esc(d.short||d.title)}</h3>${list.map(({s,i})=>`<details class="read read-item" id="read-${d.date}-${i}"><summary>${emoji[s.cat]||'📍'} ${esc(s.name)}</summary>${readBody(s)}<p class="read-map"><button type="button" data-stop="${d.date}:${i}">在地图 / 行程里看 ↗</button></p></details>`).join('')}</div>`).join('')
  + (rx.length?`<div class="read-day" style="--day-color:#4d5656"><h3>备选地点</h3>${rx.map(({s,i})=>`<details class="read read-item" id="read-extra-${i}"><summary>${emoji[s.cat]||'📍'} ${esc(s.name)}</summary>${readBody(s)}<p class="read-map"><button type="button" data-stop="extra:${i}">在地图里看 ↗</button></p></details>`).join('')}</div>`:'');
 $('changes').innerHTML = trip.changes.map(c=>`<li><strong>${esc(c.what)}</strong><p>${esc(c.why)}</p>${c.src?`<a href="${esc(c.src)}" target="_blank" rel="noopener noreferrer">来源 ↗</a>`:''}</li>`).join('');
 $('uncertain').innerHTML = trip.uncertain.map(x=>`<li>${esc(x)}</li>`).join('');
 $('phones').innerHTML = `<table><thead><tr><th>谁</th><th>电话</th><th>问什么</th></tr></thead><tbody>${trip.phones.map(([n,p,w,src])=>`<tr><td>${src?`<a href="${esc(src)}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`:esc(n)}</td><td>${/\d/.test(p)?`<a class="tel" href="tel:${esc(p.replace(/[^\d+]/g,''))}">${esc(p)}</a>`:`<span class="muted">${esc(p)}</span>`}</td><td>${esc(w)}</td></tr>`).join('')}</tbody></table>`;
 $('packing').innerHTML = trip.packing.map(([h,items])=>`<div class="panel"><h3>${esc(h)}</h3>${L_(items)}</div>`).join('');
 const b=trip.budget;
 const bEst=sum(b.rows.map(r=>r[2]));
 $('budget').innerHTML = `<p class="budget-total">${esc(hcText()+b.total)}（中值 ~$${bEst.toLocaleString()}，每人约 $${Math.round(bEst/headcount()).toLocaleString()}）</p><table><tbody>${b.rows.map(([a,v])=>`<tr><th scope="row">${esc(a)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;
 $('budget-detail').innerHTML = `<h3>门票明细</h3>${L_(b.detail)}<h3 style="margin-top:18px">省钱</h3>${L_(b.save)}`;
 const T=trip.team;
 $('team').innerHTML = `<p class="muted">${esc(T.intro)}</p><div class="team-grid">${T.roles.map(r=>`<div class="panel team-card" style="--c:${PCOL[r.name]}"><h3><span class="avatar">${esc(r.name[0])}</span>${esc(r.name)}<small> · ${esc(r.title)}</small></h3><h4>负责</h4>${L_(r.owns)}<h4>具体要做</h4>${L_(r.do)}</div>`).join('')}</div><div class="panel" style="margin-top:16px"><h3>团队规则</h3>${L_(T.rules)}</div>`;
 $('tips').innerHTML = trip.tips.map(x=>`<li>${esc(x)}</li>`).join('');
 renderTodos(); renderDashboard(); renderGantt();
 window.onRendered?.();
}

/* ---------- todos ---------- */
const URG = {3:['今天','u3'],2:['尽快','u2'],1:['路上','u1']};
/* 勾选状态：v2 按 id 存。第一次打开新版时从 v1（按任务文字存）迁移：文字或 aliases 对得上的保留，对不上的丢掉；v1 不动。 */
function loadChecked(){
 const read=k=>{ try{ const v=JSON.parse(localStorage.getItem(k)||'null'); return v&&typeof v==='object'?v:null; }catch{ return null; } };
 let st=read(TODO_KEY);
 if(!st){ st={}; const old=read(TODO_KEY_V1);
  if(old) Object.entries(old).forEach(([text,on])=>{ const t=trip.todo.find(x=>x.task===text||(x.aliases||[]).includes(text)); if(t) st[t.id]=!!on; });
  try{ localStorage.setItem(TODO_KEY,JSON.stringify(st)); }catch{} }
 checked={}; trip.todo.forEach(x=>{ checked[x.id] = x.id in st ? !!st[x.id] : !!x.done; }); // done = 已经办好，默认打勾；用户取消过就听用户的
}
function renderTodos(){
 loadChecked();
 const items=[...trip.todo].map((x,i)=>({...x,i})).sort((a,b)=>b.urgent-a.urgent);
 $('todo').innerHTML = items.map(x=>`<label class="todo-item ${URG[x.urgent][1]}"><input type="checkbox" data-todo="${esc(x.id)}" ${checked[x.id]?'checked':''}><span><span class="urg ${URG[x.urgent][1]}">${URG[x.urgent][0]}</span><strong>${esc(x.task)}</strong><span class="deadline">⏰ ${esc(x.when)} · 👤 ${esc(x.owner)}</span><small>${esc(x.note)}</small></span></label>`).join('');
 updateTodoCount();
}
function updateTodoCount(){ const n=trip.todo.filter(x=>checked[x.id]).length; $('todo-count').textContent=`${n} / ${trip.todo.length} 已完成`; }

/* ---------- dashboard ---------- */
function renderDashboard(){
 const km=sum(routes.features.map(f=>f.properties.km)), stops=sum(trip.days.map(d=>d.stops.length));
 const est=sum(trip.budget.rows.map(r=>r[2])), done=trip.todo.filter(x=>checked[x.id]).length;
 const urgentLeft=trip.todo.filter(x=>x.urgent===3&&!checked[x.id]).length;
 const k=[[trip.days.length,'天','📅'],[km.toLocaleString(),'公里（估算）','🚗'],[stops,'站点','📍'],[headcount(),'人','👥'],['~$'+Math.round(est/headcount()).toLocaleString(),'每人（估计）','💵'],[urgentLeft,'件今天必须订','⚠️']];
 $('kpis').innerHTML = k.map(([n,l,e])=>`<div class="kpi"><span class="kpi-ico">${e}</span><strong>${esc(n)}</strong><span>${esc(l)}</span></div>`).join('');
 const max=Math.max(...trip.days.map(d=>driving(d.date).km));
 $('drive-chart').innerHTML = trip.days.map(d=>{ const v=driving(d.date).km; return `<button type="button" class="bar" data-day="${d.date}" style="--h:${(v/max*100).toFixed(1)}%;--c:${d.color}" title="${shortDate(d.date)} · ${v} km"><span class="bar-v">${v}</span><span class="bar-fill"></span><span class="bar-l">${shortDate(d.date)}</span></button>`; }).join('');
 let acc=0; const seg=trip.budget.rows.map(r=>{ const a=acc/est*360; acc+=r[2]; return `${CAT[r[3]][1]} ${a.toFixed(1)}deg ${(acc/est*360).toFixed(1)}deg`; }).join(',');
 $('budget-donut').innerHTML = `<div class="donut" style="background:conic-gradient(${seg})"><div class="donut-hole"><strong>~$${est.toLocaleString()}</strong><span>${hcText()}估计中值</span></div></div><ul class="donut-legend">${trip.budget.rows.map(r=>`<li><i style="background:${CAT[r[3]][1]}"></i>${CAT[r[3]][0]}<b>${esc(r[1])}</b></li>`).join('')}</ul>`;
 $('task-progress').innerHTML = Object.keys(PCOL).filter(p=>trip.todo.some(x=>x.owner===p)).map(p=>{ const mine=trip.todo.filter(x=>x.owner===p), d=mine.filter(x=>checked[x.id]).length, pct=mine.length?d/mine.length*100:0; return `<div class="tp"><div class="tp-head"><span><span class="avatar sm" style="--c:${PCOL[p]}">${p[0]}</span>${p}</span><span>${d}/${mine.length}</span></div><div class="tp-bar"><i style="width:${pct}%;background:${PCOL[p]}"></i></div></div>`; }).join('') + `<p class="muted small">共 ${done}/${trip.todo.length}</p>`;
}

/* ---------- gantt ---------- */
function renderGantt(){
 const n=trip.days.length;
 const head=`<div class="g-row g-head"><div class="g-label"></div><div class="g-track" style="--n:${n}">${trip.days.map(d=>`<span>${shortDate(d.date)}<small>${esc(d.dow)}</small></span>`).join('')}</div></div>`;
 const bar=(from,to,label,color,extra='')=>`<span class="g-bar ${extra}" style="--s:${from};--e:${to+1};--c:${color}" title="${esc(label)}">${esc(label)}</span>`;
 const rows=[
  ['阶段', trip.days.map((d,i)=>bar(i,i,d.short,d.color)).join('')],
  ['住宿', trip.stays.map(s=>bar(s.from,s.to,s.name,'#37474f','stay')).join('')],
  ['关键点', trip.milestones.map((m,i)=>`<span class="g-ms" style="--s:${m.day};--k:${trip.milestones.filter((x,j)=>x.day===m.day&&j<i).length}" title="${esc(m.label)}"><i></i>${esc(m.label)}</span>`).join('')]];
 $('gantt-phase').innerHTML = head + rows.map(([l,b])=>`<div class="g-row"><div class="g-label">${esc(l)}</div><div class="g-track" style="--n:${n}">${b}</div></div>`).join('');
 $('gantt-tabs').innerHTML = trip.days.map((d,i)=>`<button type="button" data-gday="${i}" aria-pressed="${i===ganttDay}" style="--c:${d.color}">${shortDate(d.date)}</button>`).join('');
 renderGanttDay();
}
const CAP={food:1,sight:1.25,park:2.5,shop:2,transport:.75,hotel:.5,spa:1.25};
function renderGanttDay(){
 const d=trip.days[ganttDay], H0=6,H1=22, span=H1-H0;
 const items=d.stops.map((s,i)=>({s,i,st:parseHM(s.time)}));
 items.forEach((it,i)=>{ const nx=items[i+1]?.st; let en=it.st+(CAP[it.s.cat]||1); if(nx!=null&&nx>it.st) en=Math.min(en,nx); it.en=Math.min(en,H1); it.gap = nx!=null && nx>it.en ? [it.en,nx] : null; });
 const ticks=[]; for(let h=H0;h<=H1;h+=2) ticks.push(`<span style="left:${(h-H0)/span*100}%">${String(h).padStart(2,'0')}:00</span>`);
 const pos=(a,b)=>`left:${(a-H0)/span*100}%;width:${Math.max(1.2,(b-a)/span*100)}%`;
 $('gantt-day').innerHTML = `<div class="gd"><div class="gd-axis">${ticks.join('')}</div><div class="gd-sun" style="--f:${((SUNSET-H0)/span).toFixed(4)}" title="日落约 17:15（估计）"></div>${items.map(it=>`<div class="gd-row"><div class="gd-label">${emoji[it.s.cat]||'📍'} ${esc(it.s.name)}</div><div class="gd-track">${it.gap?`<span class="gd-gap" style="${pos(...it.gap)}"></span>`:''}<button type="button" class="gd-bar" data-stop="${d.date}:${it.i}" style="${pos(it.st,it.en)};--c:${d.color}"><b>${esc(it.s.time)}</b></button></div></div>`).join('')}</div>`;
 $$('#gantt-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.gday===ganttDay)));
}

/* ---------- map ---------- */
function stopIcon(color,i,numbered){ const s=numbered?28:12; return L.divIcon({className:'number-marker',html:`<span class="${numbered?'marker-circle':'marker-dot'}" style="--marker-color:${color}">${numbered?i+1:''}</span>`,iconSize:[s,s],iconAnchor:[s/2,s/2]}); }
function selectDay(date, scroll=true, fit=true){
 selected=date;
 $$('[data-day]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===date)));
 $$('.day-card').forEach(c=>c.classList.toggle('selected',c.dataset.date===date));
 $$('#nav-list [data-navday]').forEach(a=>a.classList.toggle('on',a.dataset.navday===date));
 if(map){ const bounds=[];
  dayLayers.forEach((ly,key)=>{ const on=date==='all'||date===key;
   ly.route.setStyle({opacity:on?.9:.12,weight:on?(date===key?6:5):3});
   ly.stops.forEach((m,i)=>{ m.setOpacity(on?1:.2); m.setIcon(stopIcon(ly.color,i,date===key)); m.setZIndexOffset(date===key?500:0); });
   if(on){ if(ly.route.getBounds().isValid()) bounds.push(ly.route.getBounds()); ly.stops.forEach(m=>bounds.push(m.getLatLng())); if(date!=='all') ly.route.bringToFront(); } });
  if(fit&&bounds.length){ const bb=L.latLngBounds(bounds), o={padding:[34,34],maxZoom:13}; if(map._loaded&&motion) map.flyToBounds(bb,{...o,duration:.8}); else map.fitBounds(bb,o); }
  const d=trip.days.find(x=>x.date===date), hud=$('map-hud');
  if(d){ const dr=driving(d.date); hud.hidden=false; hud.style.setProperty('--c',d.color); hud.innerHTML=`<b>${shortDate(d.date)} ${esc(d.dow)}</b> ${esc(d.short)}<span>🚗 ${dr.km} 公里 · ${duration(dr.min)} · 📍 ${d.stops.length}</span>`; } else hud.hidden=true; }
 if(scroll&&date!=='all'){ programmaticUntil=Date.now()+1200; $(`day-${date}`).scrollIntoView({behavior:motion?'smooth':'auto',block:'start'}); }
 window.onDaySelected?.(date);
}
function hot(key,on){ markers.get(key)?.getElement()?.classList.toggle('hot',on); document.querySelector(`.stop-button[data-stop="${key}"]`)?.classList.toggle('hot',on); }
function initMap(){
 if(!window.L){ $('map-status').textContent='地图组件没载入（网络问题），行程文字不受影响。'; return; }
 map=L.map('map',{scrollWheelZoom:false,zoomControl:false,dragging:!L.Browser.mobile});
 if(L.Browser.mobile) $('map-lock').classList.add('available');
 L.control.zoom({position:'bottomright'}).addTo(map);
 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}).addTo(map);
 const shared=new Map(); trip.days.forEach(d=>d.stops.forEach(s=>{ const k=`${s.lat},${s.lon}`; if(!shared.has(k)) shared.set(k,[]); shared.get(k).push(s); }));
 trip.days.forEach(d=>{
  const route=L.geoJSON({type:'FeatureCollection',features:routes.features.filter(f=>f.properties.date===d.date)},{style:()=>({color:d.color,weight:5,opacity:.85,className:'route-line'})}).addTo(map);
  route.on('click',()=>selectDay(d.date,true,true));
  const stops=d.stops.map((s,i)=>{ const peers=shared.get(`${s.lat},${s.lon}`), a=2*Math.PI*peers.indexOf(s)/peers.length; const p=peers.length>1?[s.lat+.0009*Math.sin(a),s.lon+.0011*Math.cos(a)]:[s.lat,s.lon];
   const key=`${d.date}:${i}`;
   const m=L.marker(p,{title:`${shortDate(d.date)} #${i+1} ${s.name}`,icon:stopIcon(d.color,i,false),riseOnHover:true}).bindPopup(popup(s),{closeButton:false,autoPanPadding:[30,30]}).addTo(map);
   m.on('click',()=>{ if(selected!==d.date) selectDay(d.date,false,false); focusListItem(key); window.onMarkerClick?.(key); });
   m.on('mouseover',()=>hot(key,true)); m.on('mouseout',()=>hot(key,false));
   markers.set(key,m); return m; });
  dayLayers.set(d.date,{route,stops,color:d.color}); });
 extraLayer=L.layerGroup();
 trip.extras.forEach((s,i)=>{ const m=L.marker([s.lat,s.lon],{title:s.name,icon:L.divIcon({className:'extra-marker',html:`<span>${emoji[s.cat]||'📍'}</span>`,iconSize:[26,26],iconAnchor:[13,13]})}).bindPopup(popup(s),{closeButton:false}).addTo(extraLayer); markers.set(`extra:${i}`,m); });
 if($('extras-toggle').checked) extraLayer.addTo(map);
 selectDay('all',false,true);
 window.onMapReady?.();
}
function focusListItem(key){ const b=document.querySelector(`.stop-button[data-stop="${key}"]`); if(!b) return; b.classList.add('flash'); setTimeout(()=>b.classList.remove('flash'),1400); if(desktop()){ programmaticUntil=Date.now()+1200; b.scrollIntoView({behavior:motion?'smooth':'auto',block:'center'}); } }
function showStop(key){
 if(!desktop()&&window.Mobile) return Mobile.stopSheet(key);
 const ex=key.startsWith('extra:'); const s = ex ? trip.extras[+key.split(':')[1]] : trip.days.find(d=>d.date===key.split(':')[0]).stops[+key.split(':')[1]];
 if(!map){ window.open(`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`,'_blank','noopener'); return; }
 if(ex){ $('extras-toggle').checked=true; extraLayer.addTo(map); } else selectDay(key.split(':')[0],false,false);
 if(!desktop() || !inView($('map'))){ programmaticUntil=Date.now()+1200; $('map').scrollIntoView({behavior:motion?'smooth':'auto',block:'center'}); }
 const m=markers.get(key); map.flyTo(m.getLatLng(),14,{duration:motion?.8:0}); setTimeout(()=>m.openPopup(), motion?820:0);
 if(!ex) focusListItem(key);
}
function inView(el){ const r=el.getBoundingClientRect(); return r.top<innerHeight && r.bottom>0; }

/* ---------- events ---------- */
function bindEvents(){
 $('map-lock').addEventListener('click',()=>{ if(!map) return; const u=!map.dragging.enabled(); u?map.dragging.enable():map.dragging.disable(); $('map-lock').setAttribute('aria-pressed',String(u)); $('map-lock').textContent=u?'锁定地图，继续滚动':'点击地图解锁拖动'; });
 $('day-selector').addEventListener('click',e=>{ const b=e.target.closest('[data-day]'); if(b) selectDay(b.dataset.day); });
 $('legend-items').addEventListener('click',e=>{ const b=e.target.closest('[data-day]'); if(b) selectDay(b.dataset.day,false,true); });
 $('drive-chart').addEventListener('click',e=>{ const b=e.target.closest('[data-day]'); if(b) selectDay(b.dataset.day,true,true); });
 $('reset-map').addEventListener('click',()=>selectDay('all',false));
 $('extras-toggle').addEventListener('change',e=>{ if(map) e.target.checked?extraLayer.addTo(map):map.removeLayer(extraLayer); });
 $('days').addEventListener('click',e=>{ const b=e.target.closest('button[data-stop]'); if(b) showStop(b.dataset.stop); });
 $('days').addEventListener('mouseover',e=>{ const b=e.target.closest('button[data-stop]'); if(b) hot(b.dataset.stop,true); });
 $('days').addEventListener('mouseout',e=>{ const b=e.target.closest('button[data-stop]'); if(b) hot(b.dataset.stop,false); });
 $('gantt-day').addEventListener('click',e=>{ const b=e.target.closest('[data-stop]'); if(b&&!desktop()&&window.Mobile){ Mobile.stopSheet(b.dataset.stop); return; } if(b){ programmaticUntil=Date.now()+1400; $('journey').scrollIntoView({behavior:motion?'smooth':'auto'}); setTimeout(()=>showStop(b.dataset.stop),motion?500:0); } });
 $('gantt-tabs').addEventListener('click',e=>{ const b=e.target.closest('[data-gday]'); if(b){ ganttDay=+b.dataset.gday; renderGanttDay(); } });
 $('reading').addEventListener('click',e=>{ const b=e.target.closest('button[data-stop]'); if(!b) return; const k=b.dataset.stop; if(!desktop()&&window.Mobile){ Mobile.stopSheet(k); return; } programmaticUntil=Date.now()+1400; $('journey').scrollIntoView({behavior:motion?'smooth':'auto'}); setTimeout(()=>showStop(k),motion?500:0); });
 $('extras').addEventListener('click',e=>{ const b=e.target.closest('[data-extra]'); if(b) showStop(`extra:${b.dataset.extra}`); });
 $('todo').addEventListener('change',e=>{ if(!e.target.matches('[data-todo]')) return; checked[e.target.dataset.todo]=e.target.checked; try{ localStorage.setItem(TODO_KEY,JSON.stringify(checked)); }catch{}
  updateTodoCount(); renderDashboard(); if(e.target.checked && trip.todo.every(x=>checked[x.id])) toast('清单全部完成！'); });
 const nav=$('navigator'), fab=$('nav-fab'); let hideT;
 const show=()=>{ clearTimeout(hideT); nav.classList.add('open'); fab.setAttribute('aria-expanded','true'); };
 const hide=(d=350)=>{ clearTimeout(hideT); hideT=setTimeout(()=>{ nav.classList.remove('open'); fab.setAttribute('aria-expanded','false'); },d); };
 $('nav-hotzone').addEventListener('mouseenter',show); nav.addEventListener('mouseenter',show); nav.addEventListener('mouseleave',()=>hide());
 document.addEventListener('mousemove',e=>{ if(innerWidth-e.clientX<18) show(); },{passive:true});
 fab.addEventListener('click',()=>nav.classList.contains('open')?hide(0):show());
 nav.addEventListener('click',e=>{ const a=e.target.closest('a'); if(!a) return; if(a.dataset.navday){ e.preventDefault(); selectDay(a.dataset.navday,true,true); } if(!desktop()) hide(0); });
 addEventListener('scroll',()=>{ const h=document.documentElement; $('progress').style.transform=`scaleX(${h.scrollTop/(h.scrollHeight-h.clientHeight||1)})`; },{passive:true});
}
function initScrollSync(){
 const io=new IntersectionObserver(es=>{ if(Date.now()<programmaticUntil||!$('follow-toggle').checked||!desktop()) return; const v=es.filter(x=>x.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top)[0]; if(v&&v.target.dataset.date!==selected) selectDay(v.target.dataset.date,false,true); },{rootMargin:'-35% 0px -55% 0px'});
 $$('.day-card').forEach(c=>io.observe(c));
 const rv=new IntersectionObserver(es=>es.forEach(x=>{ if(x.isIntersecting){ x.target.classList.add('in'); rv.unobserve(x.target); } }),{threshold:.05});
 $$('.reveal').forEach(s=>rv.observe(s));
}
let spy;
function initSectionSpy(){
 spy?.disconnect(); const links=[...$$('.section-nav a'),...$$('#nav-list > li > a')]; const vis=new Set();
 spy=new IntersectionObserver(es=>{ es.forEach(x=>x.isIntersecting?vis.add(x.target.id):vis.delete(x.target.id)); links.forEach(a=>{ vis.has(a.hash.slice(1))?a.setAttribute('aria-current','location'):a.removeAttribute('aria-current'); }); },{rootMargin:'-10% 0px -60% 0px'});
 new Set(links.map(a=>a.hash)).forEach(h=>{ const el=document.querySelector(h); if(el) spy.observe(el); });
}
async function getJSON(f){ const r=await fetch(f,{cache:'no-cache'}); if(!r.ok) throw new Error(f); return r.json(); }
async function start(){
 try{
  const [tj,rt]=await Promise.all([getJSON('trip.json'),getJSON('routes.geojson')]);
  tj.days.forEach((x,i)=>x.color=palette[i%palette.length]);
  trip=tj; routes=rt;
  bindEvents(); renderNav(); render(); initScrollSync(); $('status').textContent='';
 }catch(err){ console.error(err); window.__err=String(err.stack||err); $('status').textContent='行程数据载入失败，请检查网络后刷新。'; return; }
 try{ initMap(); }catch(err){ console.error(err); $('map-status').textContent='地图载入失败，行程文字不受影响。'; }
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start); else start();
