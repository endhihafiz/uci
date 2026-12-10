import { NextResponse } from "next/server";

// Avatar Roblox pemilik buku. URL gambar selalu diselesaikan segar lewat
// API thumbnail resmi Roblox (tanpa kunci/API key) karena URL-nya berubah
// setiap pemilik berganti pakaian; jangan pernah menanam URL CDN langsung.
const ROBLOX_USERS = [
  { key: "hapis", userId: 1312004222 },
  { key: "uci", userId: 8949189755 },
] as const;

type AvatarKey = (typeof ROBLOX_USERS)[number]["key"];
type AvatarMap = Record<AvatarKey, string | null>;

type RobloxThumbnail = {
  targetId: number;
  state: string;
  imageUrl?: string;
};

// Hasil di-cache 10 menit (Data Cache untuk panggilan ke Roblox + CDN
// Vercel untuk respons rute ini) agar pergantian pakaian menyebar dalam
// hitungan menit tanpa membebani API Roblox di setiap kunjungan.
const REVALIDATE_SECONDS = 600;
const CACHE_CONTROL =
  "public, s-maxage=600, stale-while-revalidate=86400";

export async function GET() {
  const avatars: AvatarMap = { hapis: null, uci: null };

  try {
    const ids = ROBLOX_USERS.map((user) => user.userId).join(",");
    const response = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar?userIds=${ids}&size=420x420&format=Png&isCircular=false`,
      { next: { revalidate: REVALIDATE_SECONDS } },
    );

    if (response.ok) {
      const payload = (await response.json()) as {
        data?: RobloxThumbnail[];
      };
      for (const item of payload.data ?? []) {
        const user = ROBLOX_USERS.find(
          (candidate) => candidate.userId === item.targetId,
        );
        // Status selain "Completed" (mis. "Pending" saat avatar sedang
        // digambar ulang) berarti gambar belum siap: biarkan null untuk
        // pengguna itu saja, pengguna lain tetap tampil.
        if (user && item.state === "Completed" && item.imageUrl) {
          avatars[user.key] = item.imageUrl;
        }
      }
    }
  } catch {
    // API Roblox tidak terjangkau: kembalikan null semua agar sampul
    // tetap tampil anggun tanpa stiker avatar.
  }

  return NextResponse.json(avatars, {
    headers: { "Cache-Control": CACHE_CONTROL },
  });
}
