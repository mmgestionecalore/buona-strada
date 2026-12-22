// Dati: prima sul telefono, poi sincronizzati con Supabase (funziona anche in galleria)
'use strict';
const SB_URL='https://jdswnrlwwhccaprgiutj.supabase.co', SB_KEY='sb_publishable_KWzIo5a3H7RZccitbKnG_Q_pD5aG1Tc', DOMINIO='@iltaxidipapa.github.io';
const sb=supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,storageKey:'bs-sessione'}});
const COLONNE={
  corse:{quando:null,importo:0,metodo:'contanti',nota:null,giornata:null},
  rifornimenti:{quando:null,importo:0,litri:null,km:null,pieno:true,nota:null},
  km_giorni:{giorno:null,mattina:null,sera:null,nota:null},
  note:{giorno:null,ora:null,testo:'',fatto:false},
  luoghi:{nome:'',tipo:'Altro',lat:0,lng:0,indirizzo:null,nota:null},
  interventi:{giorno:null,tipo:'',descrizione:null,km:null,officina:null,costo:null},
  scadenze:{nome:'',giorno:null,ogni_mesi:null,nota:null},
  radiotaxi:{titolo:'',telefono:null,testo:null},
  code:{quando:null,luogo:'',livello:'normale'},
  impostazioni:{valori:{}}
};
const TABELLE=Object.keys(COLONNE);
const Banca={
  db:null,
  apri(){ return this.db||(this.db=new Promise((ok,no)=>{ const r=indexedDB.open('buona-strada',1); r.onupgradeneeded=()=>r.result.createObjectStore('kv'); r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error); })); },
  async leggi(k){ const d=await this.apri(); return new Promise((ok,no)=>{ const r=d.transaction('kv').objectStore('kv').get(k); r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error); }); },
  async scrivi(o){ const d=await this.apri(); return new Promise((ok,no)=>{ const t=d.transaction('kv','readwrite'); for(const [k,v] of Object.entries(o)) t.objectStore('kv').put(v,k); t.oncomplete=()=>ok(); t.onerror=()=>no(t.error); }); },
  async svuota(){ const d=await this.apri(); return new Promise(ok=>{ const t=d.transaction('kv','readwrite'); t.objectStore('kv').clear(); t.oncomplete=()=>ok(); }); }
};
const Dati={
  utente:null, t:{}, coda:{}, cursore:{}, messaggi:[], stato:'ok', errore:'', alCambio:()=>{}, _giro:null,
  async apri(u){
    this.utente=u; const p=u.uid+':';
    for(const t of TABELLE) this.t[t]=(await Banca.leggi(p+t))||{};
    this.coda=(await Banca.leggi(p+'coda'))||{}; this.cursore=(await Banca.leggi(p+'cursore'))||{}; this.messaggi=(await Banca.leggi(p+'messaggi'))||[];
  },
  righe(t){ return Object.values(this.t[t]||{}).filter(r=>!r.eliminato); },
  una(t,id){ const r=(this.t[t]||{})[id]; return r&&!r.eliminato?r:null; },
  inCoda(){ return Object.keys(this.coda).length; },
  async salva(t,dati){
    const id=dati.id||(Date.now().toString(36)+'-'+crypto.randomUUID().slice(0,13)), prima=this.t[t][id], r={...COLONNE[t],...(prima||{}),...dati,id};
    if(!('eliminato' in dati)) r.eliminato=false;
    this.t[t][id]=r; this.coda[t+'|'+id]=Date.now()+Math.random();
    const p=this.utente.uid+':'; await Banca.scrivi({[p+t]:this.t[t],[p+'coda']:this.coda});
    this.alCambio(); this.sincronizza(); return r;
  },
  elimina(t,id){ return this.salva(t,{id,eliminato:true}); },
  sincronizza(){ if(this._giro){ this._ancora=true; return this._giro; } this._giro=this._sinc().finally(()=>{ this._giro=null; if(this._ancora){ this._ancora=false; this.sincronizza(); } }); return this._giro; },
  async _sinc(){
    const u=this.utente; if(!u) return;
    if(!navigator.onLine){ this.stato='offline'; this.alCambio(true); return; }
    const p=u.uid+':'; let cambiato=false;
    try{
      const {data:{session}}=await sb.auth.getSession();
      if(!session||session.user.id!==u.uid){ this.stato='offline'; this.alCambio(true); return; }
      this.errore='';
      for(const t of TABELLE){
        const k=Object.keys(this.coda).filter(x=>x.startsWith(t+'|')); if(!k.length) continue;
        for(let i=0;i<k.length;i+=200){
          const blocco=k.slice(i,i+200), segno=Object.fromEntries(blocco.map(x=>[x,this.coda[x]]));
          const pronta=x=>{ const r=this.t[t][x.slice(t.length+1)], o={id:r.id,user_id:u.uid,eliminato:!!r.eliminato}; for(const c in COLONNE[t]) o[c]=r[c]??null; return o; };
          let {error}=await sb.from(t).upsert(blocco.map(pronta),{onConflict:'user_id,id'});
          const fatti=error?[]:blocco;
          if(error){ if(!error.code||/^(5|PGRST0|PGRST3)/.test(error.code)&&error.code!=='PGRST301') throw error;
            for(const x of blocco){ const e=(await sb.from(t).upsert(pronta(x),{onConflict:'user_id,id'})).error; if(e) this.errore=e.message; else fatti.push(x); } }
          for(const x of fatti) if(this.coda[x]===segno[x]) delete this.coda[x];
        }
        await Banca.scrivi({[p+'coda']:this.coda});
      }
      for(const t of TABELLE){
        const da=this.cursore[t]?new Date(new Date(this.cursore[t]).getTime()-60000).toISOString():'2000-01-01T00:00:00Z'; let i=0, max=this.cursore[t]||'', mod=false;
        for(;;){
          const {data,error}=await sb.from(t).select('*').gte('updated_at',da).order('updated_at').order('id').range(i,i+999); if(error) throw error;
          for(const r of data){ if(r.updated_at>max) max=r.updated_at; const q=this.t[t][r.id]; if(this.coda[t+'|'+r.id]||(q&&q.updated_at===r.updated_at)) continue; delete r.user_id; for(const c of ['importo','litri','costo']) if(r[c]!=null) r[c]=+r[c]; if(!q||JSON.stringify({...q,updated_at:0})!==JSON.stringify({...r,updated_at:0})) cambiato=true; this.t[t][r.id]=r; mod=true; }
          if(data.length<1000) break; i+=1000;
        }
        if(max!==this.cursore[t]||mod){ this.cursore[t]=max; await Banca.scrivi({[p+t]:this.t[t],[p+'cursore']:this.cursore}); }
      }
      const {data:m,error:em}=await sb.from('messaggi').select('*').order('creato_il'); if(em) throw em;
      if(JSON.stringify(m)!==JSON.stringify(this.messaggi)){ this.messaggi=m; cambiato=true; await Banca.scrivi({[p+'messaggi']:m}); }
      this.stato=this.errore?'errore':'ok';
    }catch(e){ console.warn('sincronizzazione',e); this.stato=navigator.onLine?'errore':'offline'; }
    this.alCambio(!cambiato);
  },
  imp(k,d){ const v=(this.una('impostazioni','imp')||{valori:{}}).valori; return v&&k in v?v[k]:d; },
  setImp(o){ return this.salva('impostazioni',{id:'imp',valori:{...((this.una('impostazioni','imp')||{}).valori||{}),...o}}); }
};
const Accesso={
  async entra(username,password){
    const {data,error}=await sb.auth.signInWithPassword({email:username.trim().toLowerCase()+DOMINIO,password});
    if(error) throw new Error(/invalid/i.test(error.message)?'Nome utente o password non corretti':'Non riesco a collegarmi. Controlla la rete e riprova.');
    const {data:p,error:e2}=await sb.from('profili').select('username,nome,ruolo').eq('user_id',data.user.id).single();
    if(e2) throw new Error('Non riesco a leggere il tuo profilo. Riprova.');
    const u={uid:data.user.id,...p}; localStorage.setItem('bs-utente',JSON.stringify(u)); return u;
  },
  async attiva(codice,username,password){
    let r,j; try{ r=await fetch(SB_URL+'/functions/v1/accesso',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({codice,username,password})}); j=await r.json(); }catch{ throw new Error('Non riesco a collegarmi. Controlla la rete e riprova.'); }
    if(!r.ok) throw new Error(j.errore||'Attivazione non riuscita'); return j.username;
  },
  salvato(){ try{ return JSON.parse(localStorage.getItem('bs-utente')); }catch{ return null; } },
  async esci(){ localStorage.removeItem('bs-utente'); await sb.auth.signOut({scope:'local'}); await Banca.svuota(); }
};
