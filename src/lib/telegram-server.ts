import "server-only";

// Notifikasi Telegram khusus Hapis. Token dan chat id hanya dibaca dari
// environment variable server; kalau belum diisi, semua fungsi di sini
// diam saja (no-op) supaya deploy tetap aman sebelum bot dibuat.

const SITE_URL = "https://ucii.vercel.app";

export function getTelegramConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token) return null;
  return { token, chatId: chatId || null };
}

export function escapeTelegramHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function excerpt(value: string, max = 180) {
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

export function buildCommentMessage(input: {
  authorName: string;
  content: string;
  memoryTitle: string | null;
  isReply: boolean;
}) {
  const name = escapeTelegramHtml(excerpt(input.authorName || "Seseorang", 40));
  const title = input.memoryTitle
    ? `\ndi postingan “${escapeTelegramHtml(excerpt(input.memoryTitle, 80))}”`
    : "";
  return [
    input.isReply
      ? `💬 <b>Balasan komentar baru</b> di Our Little World`
      : `💬 <b>Komentar baru</b> di Our Little World`,
    `<b>${name}</b>${title}`,
    `“${escapeTelegramHtml(excerpt(input.content))}”`,
    SITE_URL,
  ].join("\n");
}

export function buildPostMessage(input: {
  kind: "foto" | "carousel" | "video";
  title: string;
  uploader: string | null;
  photoCount?: number;
}) {
  const label =
    input.kind === "video"
      ? "🎬 <b>Video baru</b>"
      : input.kind === "carousel"
        ? `🖼️ <b>${input.photoCount ?? ""} foto baru</b> (carousel)`.replace(
            "  ",
            " ",
          )
        : "🖼️ <b>Foto baru</b>";
  const from = input.uploader
    ? ` dari <b>${escapeTelegramHtml(input.uploader)}</b>`
    : "";
  return [
    `${label}${from} di Our Little World`,
    `“${escapeTelegramHtml(excerpt(input.title, 100))}”`,
    SITE_URL,
  ].join("\n");
}

type FetchLike = typeof fetch;

async function telegramApi(
  token: string,
  method: string,
  payload: Record<string, unknown>,
  fetchImpl: FetchLike = fetch,
) {
  const response = await fetchImpl(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    },
  );
  const data = (await response.json().catch(() => null)) as {
    ok?: boolean;
    description?: string;
    result?: unknown;
  } | null;
  if (!response.ok || !data?.ok) {
    throw new Error(data?.description || `Telegram menjawab ${response.status}`);
  }
  return data.result;
}

export async function sendTelegramMessage(
  text: string,
  fetchImpl: FetchLike = fetch,
): Promise<{ sent: boolean; reason?: string }> {
  const config = getTelegramConfig();
  if (!config) return { sent: false, reason: "token-belum-diisi" };
  if (!config.chatId) return { sent: false, reason: "chat-id-belum-diisi" };
  try {
    await telegramApi(
      config.token,
      "sendMessage",
      {
        chat_id: config.chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      },
      fetchImpl,
    );
    return { sent: true };
  } catch {
    // Notifikasi gagal tidak boleh menggagalkan komentar/unggahan.
    return { sent: false, reason: "gagal-kirim" };
  }
}

// Untuk tombol admin "Tes Telegram": kalau TELEGRAM_CHAT_ID belum diisi,
// cari chat yang pernah menyapa bot lewat getUpdates supaya Hapis bisa
// menyalin id-nya ke Vercel tanpa membuka layanan pihak ketiga.
export async function discoverTelegramChats(fetchImpl: FetchLike = fetch) {
  const config = getTelegramConfig();
  if (!config) return [];
  const result = (await telegramApi(
    config.token,
    "getUpdates",
    { limit: 20, allowed_updates: ["message"] },
    fetchImpl,
  )) as Array<{
    message?: { chat?: { id?: number; first_name?: string; username?: string } };
  }>;
  const chats = new Map<string, string>();
  for (const update of result ?? []) {
    const chat = update.message?.chat;
    if (chat?.id !== undefined) {
      chats.set(
        String(chat.id),
        chat.username ? `@${chat.username}` : chat.first_name || "chat",
      );
    }
  }
  return [...chats].map(([id, name]) => ({ id, name }));
}
