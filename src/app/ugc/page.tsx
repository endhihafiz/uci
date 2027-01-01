"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { UgcInfo } from "@/lib/ugc";
import { SEED_UGC, groupUgc, todayJakarta } from "@/lib/ugc";

// Halaman UGC gratis: simpel saja, satu kartu per info.
// Urutan: hari ini paling atas, lalu tanggal terdekat,
// yang harinya sudah lewat masuk Histori di bawah (redup).
function Card({ it, dimmed }: { it: UgcInfo; dimmed?: boolean }) {
  return (
    <article style={{
      background: "#fffdf7", border: "1px solid #f0e2d0", borderRadius: 18,
      overflow: "hidden", boxShadow: "0 4px 14px rgba(91,58,41,.07)",
      opacity: dimmed ? 0.55 : 1, filter: dimmed ? "grayscale(60%)" : undefined,
    }}>
      {it.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={it.imageUrl} alt="Item UGC gratis" style={{ width: "100%", display: "block", height: "auto", background: "#f7efe4" }} />
      )}
      <div style={{ padding: "14px 18px 18px" }}>
        <strong style={{ fontSize: 18, color: "#5b3a29" }}>
          {it.dateLine ?? "Info UGC"}{it.timeWib ? ` · Jam ${it.timeWib} WIB` : ""}
        </strong>
        {it.stock && <div style={{ color: "#3d7a34", fontWeight: 800, marginTop: 4, fontSize: 14 }}>Stok {it.stock} per UGC</div>}
        {it.mission && <p style={{ color: "#6b4a36", lineHeight: 1.5, margin: "8px 0 0", fontSize: 15 }}>{it.mission}</p>}
        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          {it.itemLink && (
            <a href={it.itemLink} target="_blank" rel="noreferrer" style={{
              flex: 1, textAlign: "center", background: "#b4552d", color: "#fff",
              borderRadius: 999, padding: "11px 0", fontWeight: 900, textDecoration: "none", fontSize: 15,
            }}>Lihat Itemnya</a>
          )}
          {it.mapLink && (
            <a href={it.mapLink} target="_blank" rel="noreferrer" style={{
              flex: 1, textAlign: "center", background: "#fff", color: "#b4552d",
              border: "2px solid #b4552d", borderRadius: 999, padding: "9px 0",
              fontWeight: 900, textDecoration: "none", fontSize: 15,
            }}>Masuk Mapnya</a>
          )}
        </div>
      </div>
    </article>
  );
}

function Section({ title, items, dimmed }: { title: string; items: UgcInfo[]; dimmed?: boolean }) {
  if (!items.length) return null;
  return (
    <section style={{ marginTop: 22 }}>
      <h2 style={{ fontSize: 16, color: dimmed ? "#a68a76" : "#b4552d", margin: "0 0 12px" }}>{title}</h2>
      <div style={{ display: "grid", gap: 18 }}>
        {items.map((it) => <Card key={it.id} it={it} dimmed={dimmed} />)}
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
    <style>{`.site-footer{display:none}`}</style>
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "20px 16px 56px", fontFamily: "var(--font-sans), sans-serif" }}>
      <Link href="/" style={{ color: "#b4552d", fontWeight: 800, textDecoration: "none", fontSize: 14 }}>← Galeri Kita</Link>
      <h1 style={{ fontSize: 26, margin: "10px 0 4px", color: "#5b3a29" }}>UGC Gratis</h1>

      <Section title="Hari ini" items={groups.today} />
      <Section title="Berikutnya" items={groups.upcoming} />
      <Section title="Histori" items={groups.history} dimmed />
      {items.length === 0 && <p style={{ color: "#8a6a55" }}>Belum ada info UGC, nanti muncul di sini yaa.</p>}
    </main>
    </>
  );
}
