import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  isValidAdminSession,
} from "@/lib/admin-server";

// Simpan baris foto baru. Sementara hanya admin yang bisa mengunggah,
// jadi insert juga lewat sini (bukan langsung dari browser) agar
// pengunjung tidak bisa menambahkan kenangan sendiri.
const R2_IMAGE = /^https:\/\/(?:[a-z0-9-]+\.r2\.dev|media\.hapis\.app)\/memories\//i;
const R2_DISPLAY = /^https:\/\/(?:[a-z0-9-]+\.r2\.dev|media\.hapis\.app)\/memories\/\d{4}\/display\/[0-9a-f-]{36}\.webp$/i;

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const uploader = body.uploader === "Uci" ? "Uci" : "Hapis";
  const imageUrl = typeof body.image_url === "string" ? body.image_url : "";
  const displayUrl = typeof body.display_url === "string" ? body.display_url : null;
  if (
    !title ||
    category.length < 1 ||
    category.length > 24 ||
    !R2_IMAGE.test(imageUrl) ||
    (displayUrl !== null && !R2_DISPLAY.test(displayUrl))
  ) {
    return NextResponse.json({ error: "Data foto tidak valid." }, { status: 400 });
  }
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Mode admin belum terhubung." }, { status: 503 });
  }
  const { error } = await supabase.from("memories").insert({
    title,
    description: "",
    image_url: imageUrl,
    display_url: displayUrl,
    is_favorite: false,
    category,
    uploader,
  });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
