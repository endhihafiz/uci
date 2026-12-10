import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";

export default function NotFound() {
  return (
    <section className="login-wrap">
      <div className="login-card" style={{ textAlign: "center" }}>
        <Sparkles aria-hidden="true" color="var(--accent)" size={25} />
        <span className="eyebrow" style={{ display: "block", marginTop: 16 }}>Nyasar sebentar</span>
        <h1>Tidak ada apa-apa di sini.</h1>
        <p>Sepertinya halaman ini jalan-jalan ke dunia lain.</p>
        <Link className="primary-button" href="/"><ArrowLeft size={14} /> Kembali ke buku kenangan</Link>
      </div>
    </section>
  );
}
