"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Clock3, Gift, MapPin, Package, Sparkles, Target } from "lucide-react";
import type { UgcInfo, UgcRich } from "@/lib/ugc";
import { SEED_UGC, enrichUgc, groupUgc, todayJakarta, ugcEventDate } from "@/lib/ugc";

// Halaman UGC gratis: clean, satu kartu per info, aksen scrapbook tipis.
// Urutan: hari ini paling atas, lalu tanggal terdekat,
// yang harinya sudah lewat masuk Histori di bawah (redup).

function statusLabel(it: UgcInfo, today: string | null): { text: string; tone: "now" | "soon" | "past" } {
  const date = ugcEventDate(it);
  if (!date || !today) return { text: "Info UGC", tone: "soon" };
  const diff = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
  if (diff === 0) return { text: "Hari ini", tone: "now" };
  if (diff === 1) return { text: "Besok", tone: "soon" };
  if (diff > 1) return { text: `${diff} hari lagi`, tone: "soon" };
  return { text: "Sudah lewat", tone: "past" };
}

// Judul item: ambil dari awal misi sebelum tanda pisah, kalau masuk akal.
function itemTitle(it: UgcInfo): string | null {
  const m = it.mission?.split(" — ")[0]?.trim();
  return m && m.length >= 4 && m.length <= 48 && !/^(afk|selesaikan|kumpulkan)/i.test(m) ? m : null;
}

function Card({ it, today, dimmed, index = 0 }: { it: UgcInfo & UgcRich; today: string | null; dimmed?: boolean; index?: number }) {
  const status = statusLabel(it, today);
  const fallbackTitle = itemTitle(it);
  const title = it.title ?? fallbackTitle;
  const missions = it.missions.length && !(it.missions.length === 1 && fallbackTitle && !it.title)
    ? it.missions
    : it.mission ? [{ text: fallbackTitle ? it.mission.slice(fallbackTitle.length).replace(/^ — /, "") : it.mission, url: null }] : [];
  const chipBg = status.tone === "now" ? "#3d7a34" : status.tone === "soon" ? "#b4552d" : "#a68a76";
  return (
    <article className="ugc-card" style={{
      position: "relative", background: "#fffdf7", border: "1px solid #f0e2d0", borderRadius: 20,
      overflow: "hidden", boxShadow: "0 6px 20px rgba(91,58,41,.08)",
      transform: `rotate(${index % 2 ? 0.6 : -0.6}deg)`, opacity: dimmed ? 0.55 : 1, filter: dimmed ? "grayscale(60%)" : undefined,
    }}>
      {it.imageUrl && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={it.imageUrl} alt="Item UGC gratis" style={{ width: "100%", display: "block", height: "auto", background: "#f7efe4" }} />
      )}
      <div style={{ padding: "16px 18px 18px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <span style={{
            display: "inline-flex", alignItems: "center", gap: 5,
            background: chipBg, color: "#fff", borderRadius: 999, padding: "5px 11px",
            fontSize: 12.5, fontWeight: 900,
          }}>
            <Sparkles size={13} strokeWidth={2.6} /> {status.text}
          </span>
          {it.stocks.length > 0 && (
            <span style={{
              display: "inline-flex", alignItems: "center", gap: 5,
              background: "#e7f2e1", color: "#3d7a34", borderRadius: 999, padding: "5px 11px",
              fontSize: 12.5, fontWeight: 900,
            }}>
              <Package size={13} strokeWidth={2.6} /> Stok {it.stocks.join(" / ")}
            </span>
          )}
        </div>
        {title && <h3 style={{ margin: 0, fontSize: 19, lineHeight: 1.25, color: "#5b3a29" }}>{title}</h3>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: title ? 8 : 0, color: "#8a6a55", fontSize: 13.5, fontWeight: 700 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <CalendarDays size={15} /> {it.dateLine ?? "Info UGC"}
          </span>
          {it.timeWib && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Clock3 size={15} /> Jam {it.timeWib} WIB{it.timeWita ? ` · ${it.timeWita} WITA` : ""}{it.timeWit ? ` · ${it.timeWit} WIT` : ""}
            </span>
          )}
        </div>
        {missions.length > 0 && (
          <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
            {missions.map((m, i) => (
              <p key={i} style={{ display: "flex", gap: 8, color: "#6b4a36", lineHeight: 1.55, margin: 0, fontSize: 15 }}>
                <Target size={17} style={{ flexShrink: 0, marginTop: 3, color: "#b4552d" }} />
                <span>
                  {m.text.charAt(0).toUpperCase() + m.text.slice(1)}
                  {m.url && <>{" "}<a href={m.url} target="_blank" rel="noreferrer" style={{ color: "#b4552d", fontWeight: 800 }}>buka linknya</a></>}
                </span>
              </p>
            ))}
          </div>
        )}
        {it.items.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
            {it.items.map((item) => (
              <a key={item.url} className="ugc-btn" href={item.url} target="_blank" rel="noreferrer" style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                background: "#fbe9dc", color: "#8a3d1c", borderRadius: 999, padding: "7px 12px",
                fontWeight: 800, textDecoration: "none", fontSize: 13, lineHeight: 1.3,
              }}><Gift size={14} style={{ flexShrink: 0 }} /> {item.name}</a>
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          {it.itemLink && it.items.length === 0 && (
            <a className="ugc-btn" href={it.itemLink} target="_blank" rel="noreferrer" style={{
              flex: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7,
              background: "#b4552d", color: "#fff", borderRadius: 999, padding: "12px 0",
              fontWeight: 900, textDecoration: "none", fontSize: 15,
            }}><Gift size={17} /> Lihat Itemnya</a>
          )}
          {it.mapLink && (
            <a className="ugc-btn" href={it.mapLink} target="_blank" rel="noreferrer" style={{
              flex: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7,
              background: "#fff", color: "#b4552d", border: "2px solid #b4552d", borderRadius: 999,
              padding: "10px 0", fontWeight: 900, textDecoration: "none", fontSize: 15,
            }}><MapPin size={17} /> Masuk Mapnya</a>
          )}
        </div>
      </div>
    </article>
  );
}

function Section({ title, items, today, dimmed }: { title: string; items: (UgcInfo & UgcRich)[]; today: string | null; dimmed?: boolean }) {
  if (!items.length) return null;
  return (
    <section style={{ marginTop: 26 }}>
      <h2 style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, color: dimmed ? "#a68a76" : "#b4552d", margin: "0 0 14px" }}>
        {title}
        <span style={{
          background: dimmed ? "#efe4d6" : "#fbe9dc", color: dimmed ? "#a68a76" : "#b4552d",
          borderRadius: 999, padding: "1px 9px", fontSize: 12.5, fontWeight: 900,
        }}>{items.length}</span>
        <span aria-hidden style={{ flex: 1, height: 2, borderRadius: 2, background: "linear-gradient(90deg,#ecd9c3,transparent)" }} />
      </h2>
      <div style={{ display: "grid", gap: 20 }}>
        {items.map((it, i) => <Card key={it.id} it={it} today={today} dimmed={dimmed} index={i} />)}
      </div>
    </section>
  );
}

export default function UgcPage() {
  const [items, setItems] = useState<(UgcInfo & UgcRich)[]>(SEED_UGC.map(enrichUgc));

  useEffect(() => {
    fetch("/api/ugc")
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d.items) && d.items.length) setItems(d.items.map(enrichUgc)); })
      .catch(() => {});
  }, []);

  const [today, setToday] = useState<string | null>(null);
  useEffect(() => { setToday(todayJakarta()); }, []);
  const groups = groupUgc(items, today ?? "9999-12-31");

  return (
    <>
    <style>{`
      .site-footer{display:none}
      body{background-image:radial-gradient(rgba(180,85,45,.10) 1.6px,transparent 1.7px);background-size:26px 26px}
      .ugc-card{transition:transform .25s ease,box-shadow .25s ease}
      @media(hover:hover){.ugc-card:hover{transform:translateY(-3px);box-shadow:0 12px 28px rgba(91,58,41,.13)}}
      .ugc-btn{transition:transform .15s ease,filter .15s ease}
      .ugc-btn:hover{filter:brightness(1.06)}
      .ugc-btn:active{transform:scale(.97)}
      @media(prefers-reduced-motion:reduce){.ugc-card,.ugc-btn{transition:none}}
    `}</style>
    <main style={{ position: "relative", maxWidth: 560, margin: "0 auto", padding: "20px 16px 56px", fontFamily: "var(--font-sans), sans-serif" }}>
      <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#b4552d", fontWeight: 800, textDecoration: "none", fontSize: 14 }}>
        <ArrowLeft size={16} /> Galeri
      </Link>
      <h1 style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 28, margin: "12px 0 2px", color: "#5b3a29" }}>
        <Gift size={26} color="#b4552d" /> UGC Gratis
      </h1>

      <Section title="Hari ini" items={groups.today} today={today} />
      <Section title="Berikutnya" items={groups.upcoming} today={today} />
      <Section title="Histori" items={groups.history} today={today} dimmed />
      {items.length === 0 && <p style={{ color: "#8a6a55" }}>Belum ada info UGC, nanti muncul di sini yaa.</p>}
    </main>
    </>
  );
}
