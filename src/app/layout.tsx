import type { Metadata } from "next";
import { Caveat, Nunito } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const handFont = Caveat({
  subsets: ["latin"],
  variable: "--font-hand",
  weight: ["500", "600", "700"],
});

const sansFont = Nunito({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "600", "700", "800", "900"],
});

export const metadata: Metadata = {
  title: {
    default: "Our Little World",
    template: "%s · Our Little World",
  },
  description:
    "Foto-foto kecil penuh cerita dari petualangan Hapis & Uci di Roblox, ditempel di buku kenangan Our Little World.",
  icons: { icon: "/icon.svg" },
  openGraph: {
    title: "Our Little World",
    description:
      "Foto-foto kecil penuh cerita dari petualangan Hapis & Uci di Roblox, ditempel di buku kenangan Our Little World.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html className={`${handFont.variable} ${sansFont.variable}`} lang="id">
      <body>
        <main className="site-main">{children}</main>
        <Toaster theme="light" position="bottom-right" richColors />
        <footer className="site-footer">
          <span aria-hidden="true" className="site-footer-mark">✿</span>
          <div aria-hidden="true" className="site-footer-doodles">
            <span>★</span>
            <span>♥</span>
            <span>✿</span>
            <span>♪</span>
            <span>☾</span>
          </div>
          <span className="site-footer-name">Our Little World</span>
          <p>
            Buku kenangan digital milik Hapis &amp; Uci — isinya foto-foto
            hasil main bareng yang sayang kalau cuma mengendap di galeri HP.
          </p>
          <p>
            Sampai ketemu di sesi main berikutnya — jangan lupa, foto dulu
            sebelum jalan lagi!
          </p>
        </footer>
      </body>
    </html>
  );
}
