import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getR2Config, isR2PublicUrl } from "@/lib/r2-server";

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
    if (isR2PublicUrl(getR2Config(), imageUrl)) return true;
    return (
      url.hostname.endsWith(".supabase.co") &&
      url.pathname.startsWith("/storage/v1/object/public/")
    );
  } catch {
    return false;
  }
}


// Foto ke-index pada postingan carousel; kolom media_items mungkin
// belum ada, jadi pemanggil mencoba select dengannya lalu mundur.
function carouselPhotoUrl(memory: Record<string, unknown>, index: number): string | null {
  const items = memory.media_items;
  if (!Array.isArray(items) || index <= 0) return null;
  const item = items[index] as Record<string, unknown> | undefined;
  return item && typeof item.url === "string" ? item.url : null;
}
function requestedIndex(request: NextRequest): number {
  const raw = Number(request.nextUrl.searchParams.get("index") ?? "0");
  return Number.isInteger(raw) && raw > 0 && raw < 6 ? raw : 0;
}

async function handle(request: NextRequest, headOnly: boolean) {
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
  let memory: Record<string, unknown> | null = null;
  let error: { message: string } | null = null;
  const withItems = await supabase
    .from("memories")
    .select("image_url,media_type,display_url,media_items")
    .eq("id", id)
    .maybeSingle();
  if (withItems.error) {
    const basic = await supabase
      .from("memories")
      .select("image_url,media_type,display_url")
      .eq("id", id)
      .maybeSingle();
    memory = basic.data;
    error = basic.error;
  } else {
    memory = withItems.data;
  }
  if (error) {
    return NextResponse.json({ error: "Kenangan gagal ditemukan." }, { status: 500 });
  }
  // URL hanya dari baris database (anti-SSRF). Foto dan video sama-sama
  // diteruskan; Range diteruskan ke upstream agar video bisa diputar dan
  // di-seek tanpa mengunduh seluruh file dulu.
  const mainUrl =
    (memory && carouselPhotoUrl(memory, requestedIndex(request))) ||
    (typeof memory?.image_url === "string" ? memory.image_url : "");
  if (!memory || !isAllowedFileUrl(mainUrl)) {
    return NextResponse.json({ error: "Kenangan tidak ditemukan." }, { status: 404 });
  }

  // Varian putar ringan video (?variant=playback): file turunan di
  // memory-videos/<tahun>/playback/<uuid>.mp4|webm, dibuat browser admin
  // saat unggah/migrasi. Tidak ada kolom database; keberadaannya dicek
  // langsung ke penyimpanan. Tidak ada varian -> 404, klien memakai asli.
  let fileUrl = mainUrl;
  if (request.nextUrl.searchParams.get("variant") === "poster") {
    // Poster/thumbnail video (display_url) lewat domain sendiri:
    // URL R2 langsung bisa terblokir di jaringan pengunjung.
    if (typeof memory.display_url !== "string" || !isAllowedFileUrl(memory.display_url)) {
      return NextResponse.json({ error: "Poster tidak tersedia." }, { status: 404 });
    }
    fileUrl = memory.display_url as string;
  } else if (request.nextUrl.searchParams.get("variant") === "playback") {
    if (memory.media_type !== "video") {
      return NextResponse.json({ error: "Varian putar hanya untuk video." }, { status: 404 });
    }
    let pathname = "";
    try { pathname = new URL(mainUrl).pathname; } catch { /* abaikan */ }
    const match = pathname.match(/^\/memory-videos\/(\d{4})\/([0-9a-f-]{36})\.(?:mp4|mov|webm)$/i);
    if (!match) {
      return NextResponse.json({ error: "Varian putar tidak tersedia." }, { status: 404 });
    }
    const origin = new URL(mainUrl).origin;
    let found: string | null = null;
    for (const ext of ["mp4", "webm"]) {
      const candidate = `${origin}/memory-videos/${match[1]}/playback/${match[2]}.${ext}`;
      try {
        const probe = await fetch(candidate, { method: "HEAD", cache: "no-store" });
        if (probe.ok) { found = candidate; break; }
      } catch { /* coba ekstensi berikutnya */ }
    }
    if (!found) {
      return NextResponse.json({ error: "Varian putar tidak tersedia." }, { status: 404 });
    }
    fileUrl = found;
  }

  const range = headOnly ? null : request.headers.get("range");
  const upstream = await fetch(fileUrl, {
    method: headOnly ? "HEAD" : "GET",
    cache: "no-store",
    headers: range ? { Range: range } : undefined,
  });
  if ((!upstream.ok && upstream.status !== 206) || (!headOnly && !upstream.body)) {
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

  return new Response(headOnly ? null : upstream.body, { status: upstream.status, headers });
}

export async function GET(request: NextRequest) {
  return handle(request, false);
}

export async function HEAD(request: NextRequest) {
  return handle(request, true);
}
