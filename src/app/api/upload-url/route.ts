import { NextResponse } from "next/server";

// Sementara unggahan foto hanya untuk admin lewat
// /api/admin/photos/upload-url. Route publik ini ditutup; untuk membuka
// lagi, kembalikan logika presigned URL ke sini.
export async function POST() {
  return NextResponse.json(
    { error: "Unggahan sementara hanya untuk admin." },
    { status: 403 },
  );
}
