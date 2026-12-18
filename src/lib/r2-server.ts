import "server-only";

import { createHash, createHmac } from "node:crypto";

// Penyimpanan file kenangan di Cloudflare R2 lewat S3 API.
// Kunci akses hanya dibaca di server; browser menerima presigned URL
// berumur pendek untuk mengunggah langsung ke R2, jadi file asli tidak
// melewati (dan tidak dikompres oleh) server situs.

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
};

export function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  const publicUrl = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

export function r2PublicUrl(config: R2Config, path: string) {
  return `${config.publicUrl}/${path}`;
}

// Bucket yang sama bisa diakses lewat domain sendiri dan alamat
// pengembangan r2.dev lama. Keduanya diterima selama masa peralihan,
// supaya foto lama tetap bisa dibuka/dihapus setelah R2_PUBLIC_URL
// diganti ke media.hapis.app.
const KNOWN_R2_PUBLIC_ORIGINS = new Set([
  "https://media.hapis.app",
  "https://pub-e138dd4c03a54c78b9ff59d2e029c37f.r2.dev",
]);

export function isR2PublicUrl(
  config: R2Config | null,
  imageUrl: string,
): boolean {
  try {
    const url = new URL(imageUrl);
    if (url.protocol !== "https:") return false;
    if (KNOWN_R2_PUBLIC_ORIGINS.has(url.origin)) return true;
    return config !== null && url.origin === new URL(config.publicUrl).origin;
  } catch {
    return false;
  }
}

// Ambil path objek dari URL publik R2. Mengembalikan null bila URL bukan
// milik bucket R2 situs ini (misalnya URL Supabase Storage lama).
export function r2PathFromPublicUrl(
  config: R2Config,
  imageUrl: string,
): string | null {
  try {
    if (!isR2PublicUrl(config, imageUrl)) return null;
    const url = new URL(imageUrl);
    const path = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    return path || null;
  } catch {
    return null;
  }
}

function sha256Hex(data: string) {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string) {
  return createHmac("sha256", key).update(data).digest();
}

function encodePath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

const REGION = "auto";
const SERVICE = "s3";

function signingKey(secretAccessKey: string, dateStamp: string) {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, REGION);
  const kService = hmac(kRegion, SERVICE);
  return hmac(kService, "aws4_request");
}

// Presigned PUT URL (SigV4 query string). Content-Type, Content-Length,
// dan Cache-Control ikut ditandatangani, jadi URL ini hanya bisa dipakai
// untuk satu file dengan tipe dan ukuran persis seperti yang diminta.
export function createR2PresignedPutUrl(
  config: R2Config,
  path: string,
  contentType: string,
  contentLength: number,
  expiresSeconds = 600,
) {
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const credential = `${config.accessKeyId}/${dateStamp}/${REGION}/${SERVICE}/aws4_request`;

  const signedHeaders = "cache-control;content-length;content-type;host";
  const query = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": credential,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": signedHeaders,
  });
  const canonicalUri = `/${config.bucket}/${encodePath(path)}`;
  const canonicalQuery = [...query.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
  const canonicalHeaders =
    `cache-control:public, max-age=31536000, immutable\n` +
    `content-length:${contentLength}\n` +
    `content-type:${contentType}\n` +
    `host:${host}\n`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const scope = `${dateStamp}/${REGION}/${SERVICE}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

// Permintaan S3 bertanda tangan header untuk operasi server (HEAD/DELETE).
async function signedR2Request(
  config: R2Config,
  method: "HEAD" | "DELETE",
  path: string,
) {
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex("");
  const canonicalUri = `/${config.bucket}/${encodePath(path)}`;
  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${REGION}/${SERVICE}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = createHmac("sha256", signingKey(config.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(`https://${host}${canonicalUri}`, {
    method,
    headers: {
      Authorization: authorization,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    },
    cache: "no-store",
  });
}

export async function headR2Object(config: R2Config, path: string) {
  const response = await signedR2Request(config, "HEAD", path);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`R2 menjawab ${response.status} saat memeriksa file.`);
  }
  return {
    contentType: response.headers.get("content-type") ?? "",
    size: Number(response.headers.get("content-length") ?? "0"),
  };
}

export async function deleteR2Object(config: R2Config, path: string) {
  const response = await signedR2Request(config, "DELETE", path);
  if (!response.ok && response.status !== 404) {
    throw new Error(`R2 menjawab ${response.status} saat menghapus file.`);
  }
}
