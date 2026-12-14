import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getR2Config } from "@/lib/r2-server";

// Unduhan file asli kenangan. Server mengambilkan file dari R2 (atau
// Supabase Storage lama) apa adanya — tanpa kompresi dan tanpa ganti
// format — lalu meneruskannya sebagai lampiran unduhan.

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
    .select("title,image_url")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "Kenangan gagal ditemukan." }, { status: 500 });
  }
  if (!memory || !isAllowedFileUrl(memory.image_url)) {
    return NextResponse.json({ error: "File kenangan tidak ditemukan." }, { status: 404 });
  }

  const upstream = await fetch(memory.image_url, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: "File gagal diambil dari penyimpanan." }, { status: 502 });
  }

  const extension =
    new URL(memory.image_url).pathname.match(/\.[a-z0-9]+$/i)?.[0] ?? ".jpg";
  const filename =
    memory.title
      .normalize("NFKC")
      .replace(/[<>:\"/\\|?*\u0000-\u001f]/g, "-")
      .trim()
      .replace(/[. ]+$/g, "")
      .slice(0, 100) || "uci-memory";

  return new Response(upstream.body, {
    headers: {
      "Content-Type":
        upstream.headers.get("content-type") ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename}${extension}"; filename*=UTF-8''${encodeURIComponent(filename + extension)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
