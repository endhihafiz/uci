"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Clock3, Gift, MapPin, Package, Sparkles, Target } from "lucide-react";
import type { UgcInfo } from "@/lib/ugc";
import { SEED_UGC, groupUgc, todayJakarta, ugcEventDate } from "@/lib/ugc";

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

function Card({ it, today, dimmed, index = 0 }: { it: UgcInfo; today: string | null; dimmed?: boolean; index?: number }) {
  const status = statusLabel(it, today);
  const title = itemTitle(it);
  const mission = title ? it.mission!.slice(title.length).replace(/^ — /, "") : it.mission;
  const chipBg = status.tone === "now" ? "#3d7a34" : status.tone === "soon" ? "#b4552d" : "#a68a76";
  return (
    <article className="ugc-card" style={{
      position: "relative", background: "#fffdf7", border: "1px solid #f0e2d0", borderRadius: 20,
      overflow: "hidden", boxShadow: "0 6px 20px rgba(91,58,41,.08)",
      transform: `rotate(${index % 2 ? 0.6 : -0.6}deg)`, opacity: dimmed ? 0.55 : 1, filter: dimmed ? "grayscale(60%)" : undefined,
    }}>
      {/* washi tape scrapbook, satu aksen hangat saja */}
      <div aria-hidden style={{
        position: "absolute", top: 10, left: "50%", transform: "translateX(-50%) rotate(-2deg)", zIndex: 2,
        width: 92, height: 20, borderRadius: 3, background: "rgba(232,180,120,.75)",
        boxShadow: "0 1px 3px rgba(91,58,41,.18)",
      }} />
      <span aria-hidden style={{ position: "absolute", top: 34, right: 10, zIndex: 2, fontSize: 20, transform: "rotate(14deg)", filter: "drop-shadow(0 2px 3px rgba(91,58,41,.3))" }}>⭐</span>
      <span aria-hidden style={{ position: "absolute", bottom: 10, left: 10, zIndex: 2, fontSize: 17, transform: "rotate(-12deg)", opacity: .9 }}>🌸</span>
      {it.imageUrl && (
        <div style={{ position: "relative" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={it.imageUrl} alt="Item UGC gratis" style={{ width: "100%", display: "block", height: "auto", background: "#f7efe4" }} />
          <span style={{
            position: "absolute", left: 12, bottom: 12, display: "inline-flex", alignItems: "center", gap: 5,
            background: chipBg, color: "#fff", borderRadius: 999, padding: "5px 11px",
            fontSize: 12.5, fontWeight: 900, boxShadow: "0 3px 10px rgba(0,0,0,.25)",
          }}>
            <Sparkles size={13} strokeWidth={2.6} /> {status.text}
          </span>
          {it.stock && (
            <span style={{
              position: "absolute", right: 12, bottom: 12, display: "inline-flex", alignItems: "center", gap: 5,
              background: "rgba(255,253,247,.94)", color: "#3d7a34", borderRadius: 999, padding: "5px 11px",
              fontSize: 12.5, fontWeight: 900, boxShadow: "0 3px 10px rgba(0,0,0,.18)",
            }}>
              <Package size={13} strokeWidth={2.6} /> Stok {it.stock}
            </span>
          )}
        </div>
      )}
      <div style={{ padding: "16px 18px 18px" }}>
        {title && <h3 style={{ margin: 0, fontSize: 19, lineHeight: 1.25, color: "#5b3a29" }}>{title}</h3>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: title ? 8 : 0, color: "#8a6a55", fontSize: 13.5, fontWeight: 700 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <CalendarDays size={15} /> {it.dateLine ?? "Info UGC"}
          </span>
          {it.timeWib && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Clock3 size={15} /> Jam {it.timeWib} WIB
            </span>
          )}
          {!it.imageUrl && it.stock && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#3d7a34" }}>
              <Package size={15} /> Stok {it.stock} per UGC
            </span>
          )}
        </div>
        {mission && (
          <p style={{ display: "flex", gap: 8, color: "#6b4a36", lineHeight: 1.55, margin: "10px 0 0", fontSize: 15 }}>
            <Target size={17} style={{ flexShrink: 0, marginTop: 3, color: "#b4552d" }} />
            <span>{mission.charAt(0).toUpperCase() + mission.slice(1)}</span>
          </p>
        )}
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          {it.itemLink && (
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

function Section({ title, items, today, dimmed }: { title: string; items: UgcInfo[]; today: string | null; dimmed?: boolean }) {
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
  const [items, setItems] = useState<UgcInfo[]>(SEED_UGC);

  useEffect(() => {
    fetch("/api/ugc")
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d.items) && d.items.length) setItems(d.items); })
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
      .ugc-doodle{position:absolute;pointer-events:none;opacity:.85;animation:ugc-float 5s ease-in-out infinite alternate}
      @keyframes ugc-float{from{transform:translateY(0) rotate(-6deg)}to{transform:translateY(-9px) rotate(7deg)}}
      @media(prefers-reduced-motion:reduce){.ugc-doodle{animation:none}}
      .ugc-card{transition:transform .25s ease,box-shadow .25s ease}
      @media(hover:hover){.ugc-card:hover{transform:translateY(-3px);box-shadow:0 12px 28px rgba(91,58,41,.13)}}
      .ugc-btn{transition:transform .15s ease,filter .15s ease}
      .ugc-btn:hover{filter:brightness(1.06)}
      .ugc-btn:active{transform:scale(.97)}
      @media(prefers-reduced-motion:reduce){.ugc-card,.ugc-btn{transition:none}}
    `}</style>
    <main style={{ position: "relative", maxWidth: 560, margin: "0 auto", padding: "20px 16px 56px", fontFamily: "var(--font-sans), sans-serif" }}>
      <span aria-hidden className="ugc-doodle" style={{ top: 54, right: 6, fontSize: 30 }}>🎁</span>
      <span aria-hidden className="ugc-doodle" style={{ top: 118, right: 44, fontSize: 19, animationDelay: "1.2s" }}>✨</span>
      <span aria-hidden className="ugc-doodle" style={{ top: 96, left: 2, fontSize: 17, animationDelay: ".6s" }}>💛</span>
      <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#b4552d", fontWeight: 800, textDecoration: "none", fontSize: 14 }}>
        <ArrowLeft size={16} /> Galeri Kita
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
