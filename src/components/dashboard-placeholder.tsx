import Link from "next/link";
import { ArrowLeft, Database } from "lucide-react";

export function DashboardPlaceholder({ title, description }: { title: string; description: string }) {
  return (
    <main className="placeholder-shell">
      <Link className="back-link" href="/"><ArrowLeft size={16} /> Energy Overview</Link>
      <header className="placeholder-header"><span><Database size={18} /></span><div><p>ANALYTICAL DASHBOARD</p><h1>{title}</h1></div></header>
      <section className="placeholder-card">
        <p>{description}</p>
        <span className="status-chip">FOUNDATION · MOCK DATA</span>
      </section>
    </main>
  );
}
