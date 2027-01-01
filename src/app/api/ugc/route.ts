import { NextResponse, type NextRequest } from "next/server";
import { createChatSupabaseClient } from "@/lib/chat-server";
import { SEED_UGC, type UgcInfo } from "@/lib/ugc";

// Info buruan UGC gratis Hapis & Uci.
// GET: daftar info (publik, sama seperti galeri).
// POST: hanya bot WA, wajib header Authorization: Bearer <UGC_BOT_SECRET>.
// Penyimpanan tabel ugc_infos (SQL di supabase/schema.sql); sebelum tabel
// dibuat, GET menampilkan info cadangan dan POST menjawab 503 setup.

export async function GET() {
  const supabase = createChatSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("ugc_infos")
      .select("*")
      .order("received_at", { ascending: false })
      .limit(50);
    if (!error && data) {
      const items: UgcInfo[] = data.map((r) => ({
        id: r.id, dateLine: r.date_line, timeWib: r.time_wib, stock: r.stock,
        mission: r.mission, itemLink: r.item_link, mapLink: r.map_link,
        raw: r.raw, source: r.source, receivedAt: r.received_at,
      }));
      return NextResponse.json({ items: items.length ? items : SEED_UGC });
    }
  }
  return NextResponse.json({ items: SEED_UGC });
}

export async function POST(request: NextRequest) {
  const secret = process.env.UGC_BOT_SECRET;
  if (!secret) return NextResponse.json({ error: "UGC_BOT_SECRET belum diatur." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Tidak boleh." }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (!body?.raw || typeof body.raw !== "string" || body.raw.length > 4000) {
    return NextResponse.json({ error: "Isi info tidak valid." }, { status: 400 });
  }
  const supabase = createChatSupabaseClient();
  if (!supabase) return NextResponse.json({ error: "Database belum siap." }, { status: 503 });
  const { error } = await supabase.from("ugc_infos").insert({
    date_line: body.dateLine ?? null, time_wib: body.timeWib ?? null,
    stock: body.stock ?? null, mission: body.mission ?? null,
    item_link: body.itemLink ?? null, map_link: body.mapLink ?? null,
    raw: body.raw, source: body.source ?? "bot",
    received_at: body.receivedAt ?? new Date().toISOString(),
  });
  if (error) {
    return NextResponse.json(
      { error: "Tabel ugc_infos belum dibuat, jalankan SQL-nya dulu yaa.", setup: true },
      { status: 503 },
    );
  }
  return NextResponse.json({ ok: true });
}
