import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { hasSameOrigin, isValidAdminSession } from "@/lib/admin-server";
import {
  createR2PresignedPutUrl,
  getR2Config,
  r2PublicUrl,
} from "@/lib/r2-server";

// Presigned URL unggahan foto admin ke Cloudflare R2.
// Sementara unggahan hanya untuk admin; untuk membuka lagi ke publik,
// pindahkan route ini kembali ke /api/upload-url dan tampilkan tombolnya.
// Tipe dan ukuran file divalidasi di sini dan ikut ditandatangani,
// jadi URL-nya tidak bisa dipakai untuk file lain.

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const PHOTO_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
};

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }

  let body: { contentType?: unknown; size?: unknown; filename?: unknown; displayForPath?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }

  if (
    typeof body.contentType !== "string" ||
    !Object.hasOwn(PHOTO_TYPES, body.contentType) ||
    typeof body.size !== "number" ||
    !Number.isInteger(body.size) ||
    body.size < 1 ||
    body.size > MAX_PHOTO_BYTES
  ) {
    return NextResponse.json(
      { error: "Format foto tidak didukung atau ukurannya melebihi 10 MB." },
      { status: 400 },
    );
  }

  const config = getR2Config();
  if (!config) {
    return NextResponse.json(
      { error: "Penyimpanan foto belum terhubung." },
      { status: 503 },
    );
  }

  // Varian tampilan WebP untuk foto asli yang baru saja diunggah:
  // path-nya diturunkan dari path asli agar keduanya selalu berpasangan.
  if (typeof body.displayForPath === "string") {
    const match = body.displayForPath.match(
      /^memories\/(\d{4})\/([0-9a-f-]{36})-[^/]+$/i,
    );
    if (!match || body.contentType !== "image/webp") {
      return NextResponse.json({ error: "Data varian tampilan tidak valid." }, { status: 400 });
    }
    const displayPath = `memories/${match[1]}/display/${match[2]}.webp`;
    return NextResponse.json({
      path: displayPath,
      uploadUrl: createR2PresignedPutUrl(config, displayPath, body.contentType, body.size),
      imageUrl: r2PublicUrl(config, displayPath),
    });
  }

  // Potong nama dasarnya saja, ekstensi selalu utuh dari tipe konten,
  // supaya nama objek tidak berakhir ".pn" dan sejenisnya.
  const extension = PHOTO_TYPES[body.contentType];
  const safeBase =
    typeof body.filename === "string"
      ? body.filename
          .replace(/\.[a-z0-9]+$/i, "")
          .replace(/[^a-zA-Z0-9._-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 80 - extension.length - 1)
          .replace(/[. -]+$/g, "")
      : "";
  const suffix = `${safeBase || "foto"}.${extension}`;
  const path = `memories/${new Date().getUTCFullYear()}/${randomUUID()}-${suffix}`;
  const uploadUrl = createR2PresignedPutUrl(
    config,
    path,
    body.contentType,
    body.size,
  );

  return NextResponse.json({
    path,
    uploadUrl,
    imageUrl: r2PublicUrl(config, path),
  });
}
