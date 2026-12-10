import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createAdminSupabaseClient,
  getAdminConfiguration,
  hasSameOrigin,
} from "@/lib/admin-server";

const VISITOR_COOKIE = "uci_like_visitor";
const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Visitor = {
  id: string;
  shouldSetCookie: boolean;
};

function signVisitorId(id: string, serviceKey: string) {
  return createHmac("sha256", serviceKey)
    .update(`uci-like:${id}`)
    .digest("base64url");
}

function getVisitor(request: NextRequest, serviceKey: string): Visitor {
  const token = request.cookies.get(VISITOR_COOKIE)?.value ?? "";
  const [id, signature, ...extra] = token.split(".");
  if (UUID_PATTERN.test(id) && signature && !extra.length) {
    const suppliedSignature = Buffer.from(signature, "base64url");
    const expectedSignature = Buffer.from(signVisitorId(id, serviceKey));
    if (
      suppliedSignature.length === expectedSignature.length &&
      timingSafeEqual(suppliedSignature, expectedSignature)
    ) {
      return { id, shouldSetCookie: false };
    }
  }

  return { id: randomUUID(), shouldSetCookie: true };
}

function respond(
  body: object,
  status: number,
  visitor?: Visitor,
  serviceKey?: string,
) {
  const response = NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

  if (visitor?.shouldSetCookie && serviceKey) {
    response.cookies.set(
      VISITOR_COOKIE,
      `${visitor.id}.${signVisitorId(visitor.id, serviceKey)}`,
      {
        httpOnly: true,
        maxAge: VISITOR_COOKIE_MAX_AGE,
        path: "/api/memories",
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      },
    );
  }

  return response;
}

async function getLikeState(
  supabase: SupabaseClient,
  memoryId: string,
  visitorId: string,
) {
  const [countResult, visitorLikeResult] = await Promise.all([
    supabase
      .from("memory_likes")
      .select("memory_id", { count: "exact", head: true })
      .eq("memory_id", memoryId),
    supabase
      .from("memory_likes")
      .select("memory_id")
      .eq("memory_id", memoryId)
      .eq("visitor_id", visitorId)
      .maybeSingle(),
  ]);

  if (countResult.error) throw countResult.error;
  if (visitorLikeResult.error) throw visitorLikeResult.error;

  return {
    count: countResult.count ?? 0,
    liked: visitorLikeResult.data !== null,
  };
}

async function resolveRequest(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return {
      error: respond({ error: "ID kenangan tidak valid." }, 400),
    } as const;
  }

  const config = getAdminConfiguration();
  const supabase = createAdminSupabaseClient();
  if (!config || !supabase) {
    return {
      error: respond(
        { error: "Fitur like belum dikonfigurasi di server." },
        503,
      ),
    } as const;
  }

  return {
    id,
    config,
    supabase,
    visitor: getVisitor(request, config.serviceKey),
  } as const;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveRequest(request, context);
  if ("error" in resolved) return resolved.error;

  try {
    const state = await getLikeState(
      resolved.supabase,
      resolved.id,
      resolved.visitor.id,
    );
    return respond(
      state,
      200,
      resolved.visitor,
      resolved.config.serviceKey,
    );
  } catch (error) {
    return respond(
      {
        error:
          error instanceof Error
            ? `Status like gagal dimuat: ${error.message}`
            : "Status like gagal dimuat.",
      },
      500,
    );
  }
}

async function updateLike(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
  liked: boolean,
) {
  if (!hasSameOrigin(request)) {
    return respond({ error: "Permintaan tidak valid." }, 403);
  }

  const resolved = await resolveRequest(request, context);
  if ("error" in resolved) return resolved.error;

  try {
    const result = liked
      ? await resolved.supabase
          .from("memory_likes")
          .upsert(
            {
              memory_id: resolved.id,
              visitor_id: resolved.visitor.id,
            },
            { onConflict: "memory_id,visitor_id", ignoreDuplicates: true },
          )
      : await resolved.supabase
          .from("memory_likes")
          .delete()
          .eq("memory_id", resolved.id)
          .eq("visitor_id", resolved.visitor.id);

    if (result.error) throw result.error;
    const state = await getLikeState(
      resolved.supabase,
      resolved.id,
      resolved.visitor.id,
    );
    return respond(
      state,
      200,
      resolved.visitor,
      resolved.config.serviceKey,
    );
  } catch (error) {
    return respond(
      {
        error:
          error instanceof Error
            ? `Like gagal diperbarui: ${error.message}`
            : "Like gagal diperbarui.",
      },
      500,
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return updateLike(request, context, true);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return updateLike(request, context, false);
}
