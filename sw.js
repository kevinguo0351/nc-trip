// 离线缓存：网页/脚本/样式/数据 network-first（有网用最新，没网用缓存）；图片 cache-first；地图瓦片不缓存。
const V='nc-v3';
const CORE=['./','index.html','style.css','dash.css','nc.css','mobile.css','app.js','mobile.js','trip.json','routes.geojson','manifest.webmanifest','img/icon-180.png','img/icon-192.png'];
const CDN=['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css','https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE).then(()=>Promise.all(CDN.map(u=>c.add(u).catch(()=>{}))))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
const put=(req,res)=>{ if(res&&res.ok&&(res.type==='basic'||res.type==='cors')){const cp=res.clone();caches.open(V).then(c=>c.put(req,cp));} return res; };
self.addEventListener('fetch',e=>{
  const req=e.request; if(req.method!=='GET') return;
  const u=new URL(req.url);
  if(u.hostname.includes('tile')||u.hostname.includes('basemaps')) return;            // 地图瓦片：不缓存
  if(u.origin!==location.origin && u.hostname!=='unpkg.com') return;
  if(req.destination==='image'||/\.(png|jpe?g|webp|gif|svg)$/i.test(u.pathname)){        // 图片：cache-first
    e.respondWith(caches.match(req).then(r=>r||fetch(req).then(res=>put(req,res))));
    return;
  }
  e.respondWith(fetch(req).then(res=>put(req,res)).catch(()=>caches.match(req,{ignoreSearch:true}).then(r=>r||(req.mode==='navigate'?caches.match('index.html'):undefined))));
});
