import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  isValidAdminSession,
} from "@/lib/admin-server";

const STORAGE_PUBLIC_PREFIX = "/storage/v1/object/public/";
const STORAGE_BUCKETS = new Set(["memories", "memory-videos"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "ID foto tidak valid." }, { status: 400 });
  }

  const supabase = createAdminSupabaseClient();
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabase || !projectUrl) {
    return NextResponse.json({ error: "Konfigurasi Supabase server belum lengkap." }, { status: 503 });
  }

  const { data: memory, error: findError } = await supabase
    .from("memories")
    .select("id,image_url")
    .eq("id", id)
    .maybeSingle();

  if (findError) {
    return NextResponse.json({ error: `Foto gagal ditemukan: ${findError.message}` }, { status: 500 });
  }
  if (!memory) {
    return NextResponse.json({ error: "Foto tidak ditemukan." }, { status: 404 });
  }

  const projectOrigin = new URL(projectUrl).origin;
  let objectPath: string;
  let storageBucket: string;
  try {
    const imageUrl = new URL(memory.image_url);
    const pathStart = imageUrl.pathname.indexOf(STORAGE_PUBLIC_PREFIX);
    if (imageUrl.origin !== projectOrigin || pathStart < 0) {
      throw new Error("Lokasi file Storage tidak cocok dengan proyek Supabase.");
    }
    const [bucket, ...pathSegments] = imageUrl.pathname
      .slice(pathStart + STORAGE_PUBLIC_PREFIX.length)
      .split("/");
    if (!bucket || !STORAGE_BUCKETS.has(bucket)) {
      throw new Error("Bucket file Storage tidak dikenali.");
    }
    storageBucket = bucket;
    objectPath = decodeURIComponent(pathSegments.join("/"));
    if (!objectPath) throw new Error("Lokasi file Storage kosong.");
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lokasi file Storage tidak valid." },
      { status: 500 },
    );
  }

  const { error: deleteError } = await supabase.from("memories").delete().eq("id", id);
  if (deleteError) {
    return NextResponse.json({ error: `Foto gagal dihapus: ${deleteError.message}` }, { status: 500 });
  }

  const { error: storageError } = await supabase.storage.from(storageBucket).remove([objectPath]);
  return NextResponse.json({
    deleted: true,
    warning: storageError
      ? `Data foto terhapus, tetapi file Storage perlu dibersihkan manual: ${storageError.message}`
      : null,
  });
}
