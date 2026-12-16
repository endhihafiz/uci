import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  isValidAdminSession,
} from "@/lib/admin-server";
import { getR2Config, headR2Object, r2PublicUrl } from "@/lib/r2-server";

// Simpan poster thumbnail permanen untuk video lama yang belum punya
// display_url. Poster dibuat di browser admin dari varian putar ringan,
// diunggah ke R2 lewat presigned URL, lalu path-nya dicatat di sini.
// Validasi: poster harus pasangan persis dari path video pada baris
// database itu dan benar-benar ada di penyimpanan sebagai WebP kecil.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }

  let body: { memoryId?: unknown; posterPath?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }
  if (
    typeof body.memoryId !== "string" ||
    !UUID_PATTERN.test(body.memoryId) ||
    typeof body.posterPath !== "string"
  ) {
    return NextResponse.json({ error: "Data poster tidak valid." }, { status: 400 });
  }

  const supabase = createAdminSupabaseClient();
  const r2 = getR2Config();
  if (!supabase || !r2) {
    return NextResponse.json({ error: "Konfigurasi server belum lengkap." }, { status: 503 });
  }

  const { data: memory, error: findError } = await supabase
    .from("memories")
    .select("id,image_url,media_type,display_url")
    .eq("id", body.memoryId)
    .maybeSingle();
  if (findError || !memory || memory.media_type !== "video") {
    return NextResponse.json({ error: "Video tidak ditemukan." }, { status: 404 });
  }
  if (memory.display_url) {
    return NextResponse.json({ displayUrl: memory.display_url });
  }

  let pathname = "";
  try { pathname = new URL(memory.image_url).pathname; } catch { /* abaikan */ }
  const match = pathname.match(/^\/memory-videos\/(\d{4})\/([0-9a-f-]{36})\.(?:mp4|mov|webm)$/i);
  const expectedPoster = match
    ? `memory-videos/${match[1]}/poster/${match[2]}.webp`
    : null;
  if (!expectedPoster || body.posterPath !== expectedPoster) {
    return NextResponse.json({ error: "Poster tidak cocok dengan videonya." }, { status: 400 });
  }

  try {
    const poster = await headR2Object(r2, body.posterPath);
    if (
      !poster ||
      poster.contentType !== "image/webp" ||
      poster.size < 1 ||
      poster.size > 2 * 1024 * 1024
    ) {
      return NextResponse.json({ error: "Poster belum terunggah dengan lengkap." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Poster gagal diperiksa." }, { status: 500 });
  }

  const displayUrl = r2PublicUrl(r2, body.posterPath);
  const { error: updateError } = await supabase
    .from("memories")
    .update({ display_url: displayUrl })
    .eq("id", body.memoryId);
  if (updateError) {
    return NextResponse.json(
      { error: `Thumbnail gagal disimpan: ${updateError.message}` },
      { status: 500 },
    );
  }
  return NextResponse.json({ displayUrl });
}
