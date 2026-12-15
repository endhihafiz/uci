import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getR2Config } from "@/lib/r2-server";

// File asli (foto layar penuh dan video), diteruskan lewat domain
// sendiri. Alasan: sebagian jaringan/browser (mis. jaringan kantor di
// laptop) memblokir domain r2.dev langsung, sehingga <img> ke R2 gagal
// dimuat sehingga overlay/video tampil hitam, padahal gambar lewat optimizer
// same-origin tampil baik. Server mengambil file asli dari R2 (atau
// Supabase Storage lama) apa adanya lalu meneruskannya inline.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isAllowedFileUrl(imageUrl: string) {
  try {
    const url = new URL(imageUrl);
    if (url.protocol !== "https:") return false;
    const config = getR2Config();
    if (config && url.origin === new URL(config.publicUrl).origin) return true;
    return (
      url.hostname.endsWith(".supabase.co") &&
      url.pathname.startsWith("/storage/v1/object/public/")
    );
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "ID kenangan tidak valid." }, { status: 400 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return NextResponse.json({ error: "Supabase belum terhubung." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const { data: memory, error } = await supabase
    .from("memories")
    .select("image_url,media_type")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "Kenangan gagal ditemukan." }, { status: 500 });
  }
  // URL hanya dari baris database (anti-SSRF). Foto dan video sama-sama
  // diteruskan; Range diteruskan ke upstream agar video bisa diputar dan
  // di-seek tanpa mengunduh seluruh file dulu.
  if (!memory || !isAllowedFileUrl(memory.image_url)) {
    return NextResponse.json({ error: "Kenangan tidak ditemukan." }, { status: 404 });
  }

  const range = request.headers.get("range");
  const upstream = await fetch(memory.image_url, {
    cache: "no-store",
    headers: range ? { Range: range } : undefined,
  });
  if ((!upstream.ok && upstream.status !== 206) || !upstream.body) {
    return NextResponse.json(
      { error: "File gagal diambil dari penyimpanan." },
      { status: 502 },
    );
  }

  const headers = new Headers({
    "Content-Type":
      upstream.headers.get("content-type") ?? "application/octet-stream",
    "Content-Disposition": "inline",
    // File asli per kenangan tidak berubah, jadi boleh di-cache lama.
    "Cache-Control": "public, max-age=31536000, immutable",
    "Accept-Ranges": upstream.headers.get("accept-ranges") ?? "bytes",
  });
  for (const name of ["content-length", "content-range", "etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }

  return new Response(upstream.body, { status: upstream.status, headers });
}
