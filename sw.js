// L'app si apre anche senza rete; con la rete prende sempre l'ultima versione
const C='bs-2', F=['./','index.html','stile.css','app.js','dati.js','dove.js','supabase.js','leaflet.js','leaflet.css','overpass.woff2','atkinson.woff2','manifest.json','icona-192.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C&&x.startsWith('bs-')).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url); if(e.request.method!=='GET'||u.origin!==location.origin) return;
  e.respondWith((async()=>{
    const c=await caches.open(C), chiave=u.pathname.endsWith('/')?'./':e.request;
    const rete=fetch(e.request,{cache:'no-cache'}).then(r=>{ if(r.ok) c.put(chiave,r.clone()); return r; });
    rete.catch(()=>{});
    const attesa=new Promise((_,no)=>setTimeout(()=>no(0),3500));
    try{ return await Promise.race([rete,attesa]); }catch{ return (await c.match(chiave,{ignoreSearch:true}))||rete; }
  })());
});
