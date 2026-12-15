import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  isValidAdminSession,
} from "@/lib/admin-server";
import {
  createR2PresignedPutUrl,
  deleteR2Object,
  getR2Config,
  headR2Object,
  r2PublicUrl,
  type R2Config,
} from "@/lib/r2-server";

// SEMENTARA (TEMPORARY): endpoint migrasi satu kali untuk memindahkan
// foto/video lama Hapis & Uci dari Supabase Storage ke Cloudflare R2.
// Hapus route ini setelah semua kenangan lama termigrasi (remaining = 0).
//
// Cara kerja: per panggilan memproses satu batch kecil (default 5,
// maks 10) supaya tidak kena timeout serverless. File asli disalin
// byte-for-byte; file lama di Supabase TIDAK dihapus. Baris yang sudah
// di R2 dilewati, jadi endpoint ini aman dipanggil berulang (idempoten).
// Varian WebP tampilan tidak dibuat di server (sharp tidak terpasang);
// display_url dibiarkan kosong dan situs menampilkan image_url, yang
// tetap dioptimalkan Next Image saat disajikan.

export const maxDuration = 60;

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const MAX_SCAN = 1000;

const EXTENSION_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

type LegacyMemory = {
  id: string;
  image_url: string;
  media_type: string | null;
  memory_date: string | null;
  created_at: string | null;
};

function isLegacySupabaseUrl(imageUrl: string) {
  try {
    const url = new URL(imageUrl);
    return (
      url.hostname.endsWith(".supabase.co") &&
      url.pathname.includes("/storage/v1/object/public/")
    );
  } catch {
    return false;
  }
}

function safeFilename(imageUrl: string, fallbackExtension: string) {
  let basename = "";
  try {
    basename = decodeURIComponent(
      new URL(imageUrl).pathname.split("/").filter(Boolean).pop() ?? "",
    );
  } catch {
    basename = "";
  }
  const cleaned = basename
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || `kenangan.${fallbackExtension}`;
}

function yearOf(memory: LegacyMemory) {
  const source = memory.memory_date ?? memory.created_at ?? "";
  const match = source.match(/^(\d{4})/);
  return match ? match[1] : String(new Date().getUTCFullYear());
}

async function uploadToR2(
  r2: R2Config,
  path: string,
  bytes: ArrayBuffer,
  contentType: string,
) {
  const uploadUrl = createR2PresignedPutUrl(
    r2,
    path,
    contentType,
    bytes.byteLength,
  );
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "cache-control": "public, max-age=31536000, immutable",
      "content-type": contentType,
    },
    body: bytes,
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`R2 menjawab ${response.status} saat mengunggah file.`);
  }
  const stored = await headR2Object(r2, path);
  if (!stored || stored.size !== bytes.byteLength) {
    throw new Error("File di R2 tidak lengkap setelah diunggah.");
  }
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json(
      {
        error:
          "SUPABASE_SERVICE_ROLE_KEY belum diatur di environment server (Vercel). Tambahkan dulu, lalu deploy ulang.",
      },
      { status: 500 },
    );
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }

  const supabase = createAdminSupabaseClient();
  const r2 = getR2Config();
  if (!supabase || !r2) {
    return NextResponse.json(
      { error: "Konfigurasi server belum lengkap." },
      { status: 503 },
    );
  }

  const rawLimit = Number(request.nextUrl.searchParams.get("limit"));
  const limit =
    Number.isInteger(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, MAX_LIMIT)
      : DEFAULT_LIMIT;

  const { data, error } = await supabase
    .from("memories")
    .select("id, image_url, media_type, memory_date, created_at")
    .ilike("image_url", "%/storage/v1/object/public/%")
    .order("created_at", { ascending: true })
    .limit(MAX_SCAN);

  if (error) {
    return NextResponse.json(
      { error: `Daftar kenangan lama gagal dibaca: ${error.message}` },
      { status: 500 },
    );
  }

  const legacy = ((data ?? []) as LegacyMemory[]).filter((memory) =>
    isLegacySupabaseUrl(memory.image_url),
  );
  const batch = legacy.slice(0, limit);
  const migrated: string[] = [];
  const errors: { id: string; error: string }[] = [];

  for (const memory of batch) {
    let r2Path: string | null = null;
    try {
      const download = await fetch(memory.image_url, { cache: "no-store" });
      if (!download.ok) {
        throw new Error(
          `File lama gagal diunduh dari Supabase (${download.status}).`,
        );
      }
      const bytes = await download.arrayBuffer();
      if (bytes.byteLength < 1) {
        throw new Error("File lama kosong.");
      }

      const filename = safeFilename(memory.image_url, "jpg");
      const extension = filename.split(".").pop()?.toLowerCase() ?? "";
      const headerType = (download.headers.get("content-type") ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const contentType =
        EXTENSION_TYPES[extension] ??
        (headerType && headerType !== "application/octet-stream"
          ? headerType
          : "application/octet-stream");
      const isVideo =
        memory.media_type === "video" ||
        contentType.startsWith("video/") ||
        memory.image_url.includes("/memory-videos/");

      r2Path = isVideo
        ? `memory-videos/${yearOf(memory)}/${randomUUID()}.${extension || "mp4"}`
        : `memories/${yearOf(memory)}/${randomUUID()}-${filename}`;

      await uploadToR2(r2, r2Path, bytes, contentType);

      const { data: updated, error: updateError } = await supabase
        .from("memories")
        .update({ image_url: r2PublicUrl(r2, r2Path), display_url: null })
        .eq("id", memory.id)
        .eq("image_url", memory.image_url)
        .select("id");

      if (updateError) {
        throw new Error(`Baris gagal diperbarui: ${updateError.message}`);
      }
      if (!updated || updated.length === 0) {
        // Baris sudah berubah (misalnya termigrasi panggilan lain);
        // buang salinan yang baru dibuat agar tidak ada file yatim.
        await deleteR2Object(r2, r2Path).catch(() => undefined);
        continue;
      }
      migrated.push(memory.id);
    } catch (caught) {
      if (r2Path) {
        await deleteR2Object(r2, r2Path).catch(() => undefined);
      }
      errors.push({
        id: memory.id,
        error: caught instanceof Error ? caught.message : "Gagal dimigrasi.",
      });
    }
  }

  return NextResponse.json(
    {
      remaining: legacy.length - migrated.length,
      migrated,
      errors,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
