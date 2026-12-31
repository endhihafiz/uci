import { NextResponse, type NextRequest } from "next/server";
import {
  getIdentityCodes,
  identityFromRequest,
  renewAdminSessionIfNeeded,
} from "@/lib/admin-server";

// Chat beneran tidak punya login sendiri lagi: identitasnya dari sesi
// admin yang sama. Rute ini hanya membaca status sesi itu.
export async function GET(request: NextRequest) {
  const codes = getIdentityCodes();
  const response = NextResponse.json(
    {
      configured: Boolean(codes.hapis && codes.uci),
      role: identityFromRequest(request),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
  renewAdminSessionIfNeeded(request, response);
  return response;
}
