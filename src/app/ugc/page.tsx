"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { UgcInfo } from "@/lib/ugc";
import { SEED_UGC } from "@/lib/ugc";

// Halaman buruan UGC gratis: simpel saja, satu kartu per info.
// Gambar dari channel di atas, tanggal/jam, stok, misi singkat, dua tombol.
export default function UgcPage() {
  const [items, setItems] = useState<UgcInfo[]>(SEED_UGC);

  useEffect(() => {
    fetch("/api/ugc")
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d.items) && d.items.length) setItems(d.items); })
      .catch(() => {});
  }, []);

  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "20px 16px 56px", fontFamily: "var(--font-sans), sans-serif" }}>
      <Link href="/" style={{ color: "#b4552d", fontWeight: 800, textDecoration: "none", fontSize: 14 }}>← Galeri Kita</Link>
      <h1 style={{ fontSize: 26, margin: "10px 0 18px", color: "#5b3a29" }}>Buruan UGC Gratis</h1>

      <div style={{ display: "grid", gap: 18 }}>
        {items.map((it) => (
          <article key={it.id} style={{
            background: "#fffdf7", border: "1px solid #f0e2d0", borderRadius: 18,
            overflow: "hidden", boxShadow: "0 4px 14px rgba(91,58,41,.07)",
          }}>
            {it.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={it.imageUrl} alt="Item UGC gratis" style={{ width: "100%", display: "block", aspectRatio: "1600/330", objectFit: "cover", background: "#f7efe4" }} />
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
        ))}
        {items.length === 0 && <p style={{ color: "#8a6a55" }}>Belum ada info buruan, nanti muncul di sini yaa.</p>}
      </div>
    </main>
  );
}
