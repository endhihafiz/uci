"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { UgcInfo } from "@/lib/ugc";
import { SEED_UGC } from "@/lib/ugc";

export default function UgcPage() {
  const [items, setItems] = useState<UgcInfo[]>(SEED_UGC);

  useEffect(() => {
    fetch("/api/ugc")
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d.items)) setItems(d.items); })
      .catch(() => {});
  }, []);

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "24px 16px 64px", fontFamily: "var(--font-sans), sans-serif" }}>
      <Link href="/" style={{ color: "#b4552d", fontWeight: 800, textDecoration: "none" }}>← Galeri Kita</Link>
      <h1 style={{ fontFamily: "var(--font-hand), cursive", fontSize: 48, margin: "12px 0 4px", color: "#5b3a29" }}>
        Buruan UGC Gratis
      </h1>
      <p style={{ color: "#8a6a55", marginTop: 0, fontWeight: 700 }}>
        Info item gratis buat diburu bareng Hapis &amp; Uci. Siapa cepat dia dapat, stoknya terbatas!
      </p>
      <div style={{ display: "grid", gap: 16, marginTop: 24 }}>
        {items.map((it) => (
          <article key={it.id} style={{
            background: "#fffdf7", border: "2px solid #f0e2d0", borderRadius: 20,
            padding: "18px 20px", boxShadow: "0 6px 18px rgba(91,58,41,.08)",
          }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline" }}>
              <strong style={{ fontSize: 22, color: "#5b3a29" }}>{it.dateLine ?? "Info UGC"}</strong>
              {it.timeWib && <span style={{ background: "#fde8d7", color: "#b4552d", borderRadius: 999, padding: "2px 12px", fontWeight: 900 }}>Jam {it.timeWib} WIB</span>}
              {it.stock && <span style={{ background: "#e7f3e4", color: "#3d7a34", borderRadius: 999, padding: "2px 12px", fontWeight: 900 }}>Stok {it.stock} per UGC</span>}
            </div>
            {it.mission && <p style={{ color: "#6b4a36", fontWeight: 700, lineHeight: 1.55 }}>{it.mission}</p>}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 8 }}>
              {it.itemLink && (
                <a href={it.itemLink} target="_blank" rel="noreferrer" style={{
                  background: "#b4552d", color: "#fff", borderRadius: 999, padding: "10px 18px",
                  fontWeight: 900, textDecoration: "none",
                }}>Lihat Itemnya</a>
              )}
              {it.mapLink && (
                <a href={it.mapLink} target="_blank" rel="noreferrer" style={{
                  background: "#fff", color: "#b4552d", border: "2px solid #b4552d", borderRadius: 999,
                  padding: "8px 18px", fontWeight: 900, textDecoration: "none",
                }}>Masuk Mapnya</a>
              )}
            </div>
          </article>
        ))}
        {items.length === 0 && <p style={{ color: "#8a6a55", fontWeight: 700 }}>Belum ada info buruan, nanti muncul di sini yaa.</p>}
      </div>
    </main>
  );
}
