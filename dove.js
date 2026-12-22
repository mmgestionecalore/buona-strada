// Dove andare: stima di chi arriva e di quanti potrebbero cercare un taxi
'use strict';
const LUOGHI_ARRIVO={
  centrale:{nome:'Centrale',tipo:'treno',lat:45.4847,lng:9.2030,peso:1,uscita:6},
  garibaldi:{nome:'Porta Garibaldi',tipo:'treno',lat:45.4845,lng:9.1876,peso:.55,uscita:6},
  rogoredo:{nome:'Rogoredo',tipo:'treno',lat:45.4337,lng:9.2390,peso:.25,uscita:5},
  lambrate:{nome:'Lambrate',tipo:'treno',lat:45.4851,lng:9.2371,peso:.2,uscita:5},
  LIN:{nome:'Linate',tipo:'aereo',lat:45.4610,lng:9.2790,quota:.16,uscita:20},
  MXP:{nome:'Malpensa',tipo:'aereo',lat:45.6275,lng:8.7130,quota:.05,uscita:35},
  BGY:{nome:'Orio al Serio',tipo:'aereo',lat:45.6680,lng:9.6990,quota:.03,uscita:25}
};
// persone a bordo che scendono (stima) e quota che cerca un taxi (stima)
function stimaTreno(t){
  const c=(t.cat+' '+t.vett).toUpperCase();
  if(/ALTA VEL|FRECCIA|ITALO|\bAV\b|\bTGV\b/.test(c)) return [280,.11,'Alta velocità'];
  if(/NOTTE|\bICN\b/.test(c)) return [180,.12,'Notte'];
  if(/INTERCITY|\bIC\b/.test(c)) return [220,.07,'Intercity'];
  if(/\bEC\b|EURO|\bEN\b|\bRJ\b/.test(c)) return [200,.1,'Eurocity'];
  if(/MXP|MALPENSA/.test(c)) return [120,.06,'Malpensa Express'];
  if(/^S\d/.test(c)) return [90,.004,'Suburbano'];
  return [180,.012,'Regionale'];
}
const Dove={
  dati:null, inCorso:null, errore:false, pos:null, finestra:45,
  async carica(forza){
    if(this.inCorso) return this.inCorso;
    if(!forza&&this.dati&&Date.now()-new Date(this.dati.quando)<120000) return;
    this.inCorso=(async()=>{ try{ const r=await fetch(SB_URL+'/functions/v1/arrivi',{signal:AbortSignal.timeout(30000)}); if(!r.ok) throw 0; const j=await r.json(); if(!j.stazioni) throw 0; this.dati=j; this.errore=false; }catch{ this.errore=true; } this.inCorso=null; })();
    return this.inCorso;
  },
  // minuti da adesso (ora di Milano), gestendo la mezzanotte
  minutiA(hhmm,adesso){ const [h,m]=hhmm.split(':').map(Number); let d=h*60+m-(adesso.getHours()*60+adesso.getMinutes()); if(d<-720) d+=1440; if(d>720) d-=1440; return d; },
  dist(a){ if(!this.pos) return null; const p=Math.PI/180,b=this.pos,x=Math.sin((a.lat-b.lat)*p/2)**2+Math.cos(a.lat*p)*Math.cos(b.lat*p)*Math.sin((a.lng-b.lng)*p/2)**2; return 12742*Math.asin(Math.sqrt(x)); },
  calcola(adesso=new Date()){
    if(!this.dati) return [];
    const eta=(adesso-new Date(this.dati.quando))/60000, out=[];
    for(const [id,L] of Object.entries(LUOGHI_ARRIVO)){
      let arrivi=[], ok=true;
      if(L.tipo==='treno'){
        const s=this.dati.stazioni.find(x=>x.id===id); ok=!!(s&&s.ok);
        arrivi=(s?s.treni:[]).filter(t=>!t.canc).map(t=>{ const [n,q,et]=stimaTreno(t); return {min:this.minutiA(t.ora,adesso)+t.rit,ora:t.ora,rit:t.rit,da:t.da,det:et+' '+t.num,bin:t.bin,persone:n*L.peso,taxi:n*L.peso*q}; });
      }else if(id==='BGY'){
        ok=this.dati.bergamo.ok;
        arrivi=this.dati.bergamo.voli.filter(v=>!v.canc).map(v=>({min:Math.round((new Date(v.stima)-adesso)/60000),ora:v.prev.slice(11,16),rit:Math.max(0,Math.round((new Date(v.stima)-new Date(v.prev))/60000)),da:v.da,det:v.volo,persone:v.posti*.88,taxi:v.posti*.88*L.quota}));
      }else{
        ok=this.dati.radar.ok;
        arrivi=(this.dati.radar.v[id]||[]).map(v=>({min:Math.round(v.min-eta),da:v.da||'Provenienza non nota',det:v.volo,forse:!v.certo,persone:v.posti*.82,taxi:v.posti*.82*L.quota}));
      }
      arrivi=arrivi.map(a=>({...a,fuori:a.min+L.uscita})).sort((a,b)=>a.fuori-b.fuori);
      const vicini=arrivi.filter(a=>a.fuori>=-8&&a.fuori<=this.finestra), som=k=>vicini.reduce((s,a)=>s+a[k],0);
      // momento migliore: i 15 minuti con più persone in uscita
      let picco=null,mx=0; for(const a of vicini){ const v=vicini.filter(b=>b.fuori>=a.fuori&&b.fuori<a.fuori+15).reduce((s,b)=>s+b.taxi,0); if(v>mx+.01){mx=v;picco=a.fuori;} }
      out.push({id,...L,ok,arrivi:arrivi.filter(a=>a.fuori>=-8),n:vicini.length,persone:som('persone'),taxi:som('taxi'),picco,km:this.dist(L)});
    }
    // a parità di richiesta conviene il posto vicino
    const punti=x=>x.ok?x.taxi*(x.km==null?1:1/(1+x.km*1.3/18)):-1;
    return out.sort((a,b)=>punti(b)-punti(a));
  },
  livello(x){ return !x.ok?'nd':x.taxi>=45?'alta':x.taxi>=16?'media':'bassa'; }
};
const tondo=n=>n<10?Math.round(n):n<100?Math.round(n/5)*5:Math.round(n/50)*50;
