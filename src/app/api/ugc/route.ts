import { NextResponse, type NextRequest } from "next/server";
import { createChatSupabaseClient } from "@/lib/chat-server";
import { getR2Config, createR2PresignedPutUrl, r2PublicUrl } from "@/lib/r2-server";
import { SEED_UGC, type UgcInfo } from "@/lib/ugc";

// Info UGC gratis Hapis & Uci.
// GET: daftar info (publik, sama seperti galeri).
// POST: hanya bot WA, wajib header Authorization: Bearer <UGC_BOT_SECRET>.
// Bot boleh menyertakan gambar channel sebagai imageBase64 (+imageType);
// gambar diunggah ke R2 prefix ugc/ dan URL-nya disimpan di image_url.
// Penyimpanan tabel ugc_infos (SQL di supabase/ugc.sql); sebelum tabel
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
        id: r.id, dateLine: r.date_line, eventDate: r.event_date ?? null, timeWib: r.time_wib, stock: r.stock,
        mission: r.mission, itemLink: r.item_link, mapLink: r.map_link,
        imageUrl: r.image_url ?? null,
        raw: r.raw, source: r.source, receivedAt: r.received_at,
      }));
      // Seed selalu digabung (info manual dari screenshot tidak hilang
      // begitu bot mulai mengisi tabel), dedupe lawan isi DB.
      const key = (it: UgcInfo) =>
        `${it.mapLink ?? it.itemLink ?? ""}|${it.eventDate ?? it.dateLine ?? ""}|${(it.mission ?? it.raw).slice(0, 60).toLowerCase()}`;
      const seen = new Set(items.map(key));
      const merged = [...items, ...SEED_UGC.filter((s) => !seen.has(key(s)))];
      return NextResponse.json({ items: merged });
    }
  }
  return NextResponse.json({ items: SEED_UGC });
}

async function uploadImage(imageBase64: unknown, imageType: unknown): Promise<string | null> {
  if (typeof imageBase64 !== "string" || !imageBase64) return null;
  if (imageBase64.length > 4_500_000) return null; // maks ~3,3 MB
  const type = typeof imageType === "string" && /^image\/(jpeg|png|webp)$/.test(imageType)
    ? imageType : "image/jpeg";
  const config = getR2Config();
  if (!config) return null;
  const bytes = Buffer.from(imageBase64, "base64");
  if (!bytes.length) return null;
  const ext = type.split("/")[1].replace("jpeg", "jpg");
  const path = `ugc/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const url = createR2PresignedPutUrl(config, path, type, bytes.length);
  const res = await fetch(url, {
    method: "PUT",
    headers: { "content-type": type, "content-length": String(bytes.length), "cache-control": "public, max-age=31536000, immutable" },
    body: bytes,
  });
  return res.ok ? r2PublicUrl(config, path) : null;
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
  const imageUrl = await uploadImage(body.imageBase64, body.imageType).catch(() => null);
  const row: Record<string, unknown> = {
    date_line: body.dateLine ?? null,
    event_date: typeof body.eventDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.eventDate) ? body.eventDate : null, time_wib: body.timeWib ?? null,
    stock: body.stock ?? null, mission: body.mission ?? null,
    item_link: body.itemLink ?? null, map_link: body.mapLink ?? null,
    raw: body.raw, source: body.source ?? "bot",
    received_at: body.receivedAt ?? new Date().toISOString(),
  };
  if (imageUrl) row.image_url = imageUrl;
  let { error } = await supabase.from("ugc_infos").insert(row);
  if (error && (imageUrl || row.event_date)) {
    // Kolom image_url/event_date mungkin belum ditambah; simpan tanpa itu dulu.
    delete row.image_url;
    delete row.event_date;
    ({ error } = await supabase.from("ugc_infos").insert(row));
  }
  if (error) {
    return NextResponse.json(
      { error: "Tabel ugc_infos belum dibuat, jalankan SQL-nya dulu yaa.", setup: true },
      { status: 503 },
    );
  }
  return NextResponse.json({ ok: true, imageUrl });
}
