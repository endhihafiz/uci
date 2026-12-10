import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";

export default function NotFound() {
  return (
    <section className="login-wrap">
      <div className="login-card" style={{ textAlign: "center" }}>
        <Sparkles aria-hidden="true" color="var(--accent)" size={25} />
        <span className="eyebrow" style={{ display: "block", marginTop: 16 }}>A little detour</span>
        <h1>Nothing here.</h1>
        <p>Looks like this page wandered off into another world.</p>
        <Link className="primary-button" href="/"><ArrowLeft size={14} /> Back to our world</Link>
      </div>
    </section>
  );
}
