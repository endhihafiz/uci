import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getR2Config, isR2PublicUrl } from "@/lib/r2-server";

// Unduhan file asli kenangan. Server mengambilkan file dari R2 (atau
// Supabase Storage lama) apa adanya — tanpa kompresi dan tanpa ganti
// format — lalu meneruskannya sebagai lampiran unduhan.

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
  let memory: Record<string, unknown> | null = null;
  let error: { message: string } | null = null;
  const withItems = await supabase
    .from("memories")
    .select("title,image_url,media_items")
    .eq("id", id)
    .maybeSingle();
  if (withItems.error) {
    const basic = await supabase
      .from("memories")
      .select("title,image_url")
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
  const fileUrl =
    (memory && carouselPhotoUrl(memory, requestedIndex(request))) ||
    (typeof memory?.image_url === "string" ? memory.image_url : "");
  if (!memory || !isAllowedFileUrl(fileUrl)) {
    return NextResponse.json({ error: "File kenangan tidak ditemukan." }, { status: 404 });
  }

  const upstream = await fetch(fileUrl, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: "File gagal diambil dari penyimpanan." }, { status: 502 });
  }

  // Ekstensi dari URL tidak selalu utuh: nama objek lama bisa terpotong
  // di batas panjang (mis. ".png" menjadi ".pn"). Jadi ekstensi URL hanya
  // dipakai bila dikenal; selain itu pakai tipe konten file aslinya.
  const KNOWN_EXTENSIONS = new Set([
    ".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif",
    ".mp4", ".mov", ".webm", ".m4v",
  ]);
  const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/avif": ".avif",
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/webm": ".webm",
    "video/x-m4v": ".m4v",
  };
  const urlExtension =
    new URL(fileUrl).pathname.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase() ??
    "";
  const contentType = (upstream.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const extension = KNOWN_EXTENSIONS.has(urlExtension)
    ? urlExtension
    : (EXTENSION_BY_CONTENT_TYPE[contentType] ?? ".jpg");
  const filename =
    String(memory.title ?? "")
      .normalize("NFKC")
      .replace(/[<>:\"/\\|?*\u0000-\u001f]/g, "-")
      .trim()
      .replace(/\.(?:jpe?g|png|webp|avif|gif|mp4|mov|webm|m4v)$/i, "")
      .replace(/[. ]+$/g, "")
      .slice(0, 100)
      .replace(/[. ]+$/g, "") || "uci-memory";

  return new Response(upstream.body, {
    headers: {
      "Content-Type":
        upstream.headers.get("content-type") ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename}${extension}"; filename*=UTF-8''${encodeURIComponent(filename + extension)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
