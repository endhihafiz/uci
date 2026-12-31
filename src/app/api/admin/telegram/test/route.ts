import { NextResponse, type NextRequest } from "next/server";
import { hasSameOrigin, isValidAdminSession } from "@/lib/admin-server";
import {
  discoverTelegramChats,
  getTelegramConfig,
  sendTelegramMessage,
} from "@/lib/telegram-server";

// Tombol admin "Tes Telegram". Hanya admin yang bisa memanggilnya.
// Kalau TELEGRAM_CHAT_ID belum diisi tetapi token sudah ada, endpoint ini
// menunjukkan chat id yang pernah menyapa bot supaya bisa disalin ke
// Vercel. Token tidak pernah dikirim ke browser.

let lastTestAt = 0;

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }
  if (Date.now() - lastTestAt < 10_000) {
    return NextResponse.json({
      ok: true,
      message: "Baru saja dites, tunggu sebentar yaa.",
    });
  }
  lastTestAt = Date.now();

  const config = getTelegramConfig();
  if (!config) {
    return NextResponse.json({
      ok: true,
      configured: false,
      message:
        "TELEGRAM_BOT_TOKEN belum diisi di Vercel. Buat bot lewat @BotFather, isi tokennya, lalu redeploy.",
    });
  }
  if (!config.chatId) {
    try {
      const chats = await discoverTelegramChats();
      return NextResponse.json({
        ok: true,
        configured: false,
        chats,
        message: chats.length
          ? `TELEGRAM_CHAT_ID belum diisi. Chat yang pernah menyapa bot: ${chats
              .map((chat) => `${chat.name} = ${chat.id}`)
              .join(", ")}. Salin id kamu ke Vercel lalu redeploy.`
          : "TELEGRAM_CHAT_ID belum diisi dan belum ada yang menyapa bot. Buka bot kamu di Telegram, tekan Start/kirim /start, lalu tes lagi di sini.",
      });
    } catch {
      return NextResponse.json({
        ok: true,
        configured: false,
        message:
          "Token Telegram ditolak. Periksa lagi TELEGRAM_BOT_TOKEN di Vercel (salin persis dari @BotFather).",
      });
    }
  }

  const result = await sendTelegramMessage(
    "🔔 <b>Tes notifikasi Our Little World</b>\nHalo Hapis, bot Telegram-nya sudah nyambung. Komentar dan postingan baru bakal dikabari ke sini yaa.\nhttps://ucii.vercel.app",
  );
  return NextResponse.json({
    ok: true,
    configured: true,
    sent: result.sent,
    message: result.sent
      ? "Pesan tes terkirim, cek Telegram kamu yaa."
      : "Pesan tes gagal terkirim. Pastikan kamu sudah menekan Start di bot dan TELEGRAM_CHAT_ID benar.",
  });
}
