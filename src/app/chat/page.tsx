"use client";
import { useEffect, useState } from "react";

type Msg = { from: "hapis" | "uci" | "system"; text: string; time?: string };
const groups: { date: string; msgs: Msg[] }[] = [
  { date: "23 Mei · 7:57 PM", msgs: [
    { from: "system", text: "You unlocked chat without filters and Party voice! Community standards apply" },
  ]},
  { date: "23 Mei · 8:00 PM", msgs: [
    { from: "hapis", text: "ikuttttttttttttttttt" },
    { from: "uci", text: "oke" },
    { from: "uci", text: "bentar" },
  ]},
  { date: "24 Mei · 7:40 PM", msgs: [
    { from: "hapis", text: "yusii main kahh" },
    { from: "uci", text: "ikuttttttt" },
    { from: "hapis", text: "main apa maksudnya?" },
    { from: "uci", text: "main map lain" },
  ]},
  { date: "24 Mei · 7:42 PM", msgs: [
    { from: "uci", text: "enggak pis, aku out karena ngelag td" },
  ]},
  { date: "24 Mei · 7:43 PM", msgs: [
    { from: "uci", text: "aku aja bingung mau main apa" },
    { from: "uci", text: "mangkanya td join km" },
  ]},
  { date: "24 Mei · 7:45 PM", msgs: [
    { from: "hapis", text: "mainn apa ajaaaa semua map pilihan yusi seru seruuu" },
    { from: "hapis", text: "lesgooo ga sieeee" },
    { from: "uci", text: "hazzle pasti nyuap" },
  ]},
  { date: "24 Mei · 7:49 PM", msgs: [
    { from: "hapis", text: "gajadiiii pilihannya yusii elekkkk" },
    { from: "uci", text: "horang dalammm" },
  ]},
];

export default function ChatPage() {
  const [dark, setDark] = useState(true);
  const [avatars, setAvatars] = useState<{ hapis?: string; uci?: string }>({});
  useEffect(() => {
    fetch("/api/roblox-avatars").then(r => r.json()).then(d => setAvatars(d)).catch(() => {});
  }, []);
  const c = dark
    ? { bg:"#0f1013", panel:"#17181d", side:"#121318", text:"#f2f3f5", muted:"#9aa0aa", bubble:"#2b2d33", border:"#26282f", input:"#1b1c21" }
    : { bg:"#f4f4f6", panel:"#ffffff", side:"#eceef2", text:"#17181d", muted:"#6b7280", bubble:"#e8eaef", border:"#dde1e8", input:"#ffffff" };
  return (
    <div className="chat-page" style={{ background:c.bg, color:c.text, minHeight:"100dvh", fontFamily:"var(--font-sans),system-ui,sans-serif" }}>
      <style>{`.site-footer{display:none!important}.site-main{padding:0!important;max-width:none!important}`}</style>
      <div style={{ display:"flex", maxWidth:1200, margin:"0 auto", minHeight:"100dvh" }}>
        <aside className="chat-side" style={{ width:320, background:c.side, borderRight:`1px solid ${c.border}`, padding:20 }}>
          <h1 style={{ fontSize:28, margin:"4px 0 16px" }}>Chat</h1>
          <div style={{ background:c.input, border:`1px solid ${c.border}`, borderRadius:999, padding:"10px 16px", color:c.muted }}>⌕&nbsp; Cari</div>
          <div style={{ display:"flex", gap:12, alignItems:"center", marginTop:22, padding:12, borderRadius:14, background:c.panel }}>
            {avatars.uci ? <img src={avatars.uci} alt="Uci" width={48} height={48} style={{borderRadius:"50%",objectFit:"cover"}}/> : <div style={{width:48,height:48,borderRadius:"50%",background:"#3b82f6"}}/>}
            <div><strong>uciiii</strong><div style={{color:c.muted,fontSize:13}}>Percakapan pertama · 23 Mei</div></div>
          </div>
          <p style={{color:c.muted,fontSize:13,lineHeight:1.6,marginTop:24}}>Awal chat Hapis &amp; Uci, disimpan apa adanya. Gaada kiri tanpa kanan, gaada uciii tanpa haphap.</p>
          <a href="/" style={{color:"#3b82f6",fontWeight:700}}>← Kembali ke galeri</a>
        </aside>
        <section style={{ flex:1, display:"flex", flexDirection:"column", minWidth:0, background:c.panel }}>
          <header style={{ display:"flex", alignItems:"center", gap:12, padding:"14px 18px", borderBottom:`1px solid ${c.border}` }}>
            <a href="/" aria-label="Kembali" style={{color:c.text,textDecoration:"none",fontSize:22}}>←</a>
            {avatars.uci && <img src={avatars.uci} alt="Uci" width={44} height={44} style={{borderRadius:"50%",objectFit:"cover"}}/>}
            <div style={{flex:1,minWidth:0}}><strong style={{fontSize:19}}>uciiii</strong><div style={{color:c.muted,fontSize:13}}>Tepercaya • Chat tanpa filter</div></div>
            <button onClick={()=>setDark(!dark)} aria-label="Ganti mode terang gelap" style={{background:c.bubble,color:c.text,border:0,borderRadius:999,padding:"9px 14px",fontWeight:800,cursor:"pointer"}}>{dark?"☀️ Terang":"🌙 Gelap"}</button>
          </header>
          <div style={{ flex:1, overflowY:"auto", padding:"22px 18px 30px" }}>
            <p style={{textAlign:"center",color:c.muted,fontWeight:700}}>Percakapan pertama dengan uciiii</p>
            {groups.map(g=>(
              <div key={g.date}>
                <p style={{textAlign:"center",color:c.muted,fontSize:13,margin:"26px 0 12px"}}>{g.date}</p>
                {g.msgs.map((m,i)=> m.from==="system" ? (
                  <p key={i} style={{textAlign:"center",color:c.muted,fontSize:13,maxWidth:420,margin:"0 auto"}}>{m.text}</p>
                ) : (
                  <div key={i} style={{display:"flex",justifyContent:m.from==="hapis"?"flex-end":"flex-start",alignItems:"flex-end",gap:8,margin:"6px 0"}}>
                    {m.from==="uci" && (avatars.uci ? <img src={avatars.uci} alt="" width={30} height={30} style={{borderRadius:"50%",objectFit:"cover"}}/> : <span style={{width:30}}/>)}
                    <div style={{maxWidth:"78%",background:m.from==="hapis"?"#2f6bff":c.bubble,color:m.from==="hapis"?"#fff":c.text,padding:"11px 16px",borderRadius:22,lineHeight:1.45,overflowWrap:"anywhere"}}>{m.text}</div>
                  </div>
                ))}
              </div>
            ))}
            <p style={{textAlign:"center",color:c.muted,fontSize:13,marginTop:34}}>— bersambung —</p>
          </div>
          <footer style={{display:"flex",gap:10,alignItems:"center",padding:14,borderTop:`1px solid ${c.border}`}}>
            <span style={{fontSize:24,color:c.muted}}>+</span>
            <div style={{flex:1,border:`1px solid ${c.border}`,background:c.input,borderRadius:14,padding:"13px 16px",color:c.muted}}>Katakan sesuatu</div>
            <span style={{color:c.muted,fontSize:20}}>➤</span>
          </footer>
        </section>
      </div>
      <style>{`@media(max-width:760px){.chat-side{display:none!important}}`}</style>
    </div>
  );
}
