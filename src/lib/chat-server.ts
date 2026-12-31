import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { identityFromRequest, type Identity } from "@/lib/admin-server";

// Chat beneran khusus Hapis & Uci. Tidak ada login terpisah: identitas
// diambil dari sesi admin yang sama (kode biasanya = Uci, kode baru
// Hapis = Hapis, dua-duanya admin), jadi pengirim tidak bisa
// dipalsukan dari browser.

export type ChatRole = Identity;

export function chatRoleFromRequest(request: NextRequest): ChatRole | null {
  return identityFromRequest(request);
}

export function createChatSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
