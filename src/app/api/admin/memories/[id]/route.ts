import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  isValidAdminSession,
} from "@/lib/admin-server";
import {
  deleteR2Object,
  getR2Config,
  r2PathFromPublicUrl,
} from "@/lib/r2-server";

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

  // Kolom display_url mungkin belum ditambahkan di database; coba
  // dengan kolom itu dulu, mundur ke pilihan dasar bila ditolak.
  let memory: {
    id: string;
    image_url: string;
    display_url?: string | null;
    media_items?: { url: string; display_url?: string | null }[] | null;
  } | null = null;
  let findError: { message: string } | null = null;
  const withDisplay = await supabase
    .from("memories")
.select("id,image_url,display_url,media_items")
    .eq("id", id)
    .maybeSingle();
  if (withDisplay.error) {
    const basic = await supabase
      .from("memories")
      .select("id,image_url")
      .eq("id", id)
      .maybeSingle();
    memory = basic.data;
    findError = basic.error;
  } else {
    memory = withDisplay.data;
  }

  if (findError) {
    return NextResponse.json({ error: `Foto gagal ditemukan: ${findError.message}` }, { status: 500 });
  }
  if (!memory) {
    return NextResponse.json({ error: "Foto tidak ditemukan." }, { status: 404 });
  }

  // File baru tinggal di R2; kenangan lama masih di Supabase Storage
  // sampai migrasi selesai. Keduanya harus bisa dihapus dari sini.
  const r2 = getR2Config();
  const r2Path = r2 ? r2PathFromPublicUrl(r2, memory.image_url) : null;
  let legacyBucket: string | null = null;
  let legacyPath = "";
  if (!r2Path) {
    try {
      const projectOrigin = new URL(projectUrl).origin;
      const imageUrl = new URL(memory.image_url);
      const pathStart = imageUrl.pathname.indexOf(STORAGE_PUBLIC_PREFIX);
      if (imageUrl.origin !== projectOrigin || pathStart < 0) {
        throw new Error("Lokasi file tidak cocok dengan penyimpanan situs ini.");
      }
      const [bucket, ...pathSegments] = imageUrl.pathname
        .slice(pathStart + STORAGE_PUBLIC_PREFIX.length)
        .split("/");
      if (!bucket || !STORAGE_BUCKETS.has(bucket)) {
        throw new Error("Bucket file tidak dikenali.");
      }
      legacyBucket = bucket;
      legacyPath = decodeURIComponent(pathSegments.join("/"));
      if (!legacyPath) throw new Error("Lokasi file kosong.");
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Lokasi file tidak valid." },
        { status: 500 },
      );
    }
  }

  const { error: deleteError } = await supabase.from("memories").delete().eq("id", id);
  if (deleteError) {
    return NextResponse.json({ error: `Foto gagal dihapus: ${deleteError.message}` }, { status: 500 });
  }

  let storageWarning: string | null = null;
  // Semua foto carousel ikut dibersihkan (selain foto pertama di bawah).
  if (r2 && Array.isArray(memory.media_items)) {
    for (const item of memory.media_items.slice(1)) {
      for (const url of [item.url, item.display_url]) {
        const path = url ? r2PathFromPublicUrl(r2, url) : null;
        if (!path) continue;
        try {
          await deleteR2Object(r2, path);
        } catch {
          storageWarning =
            "Data foto terhapus, tetapi sebagian file carousel di R2 perlu dibersihkan manual.";
        }
      }
    }
  }
  // Varian tampilan WebP ikut dibersihkan bila ada.
  const displayPath =
    r2 && memory.display_url
      ? r2PathFromPublicUrl(r2, memory.display_url)
      : null;
  if (r2 && displayPath) {
    try {
      await deleteR2Object(r2, displayPath);
    } catch {
      storageWarning =
        "Data foto terhapus, tetapi varian tampilan di R2 perlu dibersihkan manual.";
    }
  }
  // Varian putar ringan video ikut dibersihkan bila ada.
  const playbackMatch = r2Path?.match(
    /^memory-videos\/(\d{4})\/([0-9a-f-]{36})\.(?:mp4|mov|webm)$/i,
  );
  if (r2 && playbackMatch) {
    for (const ext of ["mp4", "webm"]) {
      try {
        await deleteR2Object(
          r2,
          `memory-videos/${playbackMatch[1]}/playback/${playbackMatch[2]}.${ext}`,
        );
      } catch { /* mungkin memang tidak ada */ }
    }
  }
  if (r2 && r2Path) {
    try {
      await deleteR2Object(r2, r2Path);
    } catch (error) {
      storageWarning = `Data foto terhapus, tetapi file di R2 perlu dibersihkan manual: ${error instanceof Error ? error.message : "penyimpanan tidak menjawab"}`;
    }
  } else if (legacyBucket) {
    const { error: storageError } = await supabase.storage
      .from(legacyBucket)
      .remove([legacyPath]);
    if (storageError) {
      storageWarning = `Data foto terhapus, tetapi file Storage perlu dibersihkan manual: ${storageError.message}`;
    }
  }
  return NextResponse.json({ deleted: true, warning: storageWarning });
}
