"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  CircleGauge,
  CloudSun,
  Factory,
  Grid3X3,
  LayoutDashboard,
  Map,
  Settings,
  Zap,
} from "lucide-react";

const links = [
  { href: "/", label: "Energy overview", icon: LayoutDashboard },
  { href: "/dashboards/generation", label: "Generation", icon: Factory },
  { href: "/dashboards/markets", label: "Market", icon: CircleGauge },
  { href: "/dashboards/grid", label: "Grid", icon: Grid3X3 },
  { href: "/dashboards/assets", label: "Map", icon: Map },
  { href: "/dashboards/weather", label: "Weather", icon: CloudSun },
  { href: "/dashboards/incidents", label: "Activity", icon: Activity },
];

export function AppNavigation() {
  const pathname = usePathname();
  return (
    <aside className="sidebar">
      <div className="brand-mark"><Zap size={19} fill="currentColor" /></div>
      <nav className="side-nav" aria-label="Dashboards">
        {links.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link key={href} className={`nav-icon${active ? " active" : ""}`} href={href} aria-label={label} aria-current={active ? "page" : undefined}>
              <Icon size={19} />
            </Link>
          );
        })}
      </nav>
      <button className="nav-icon settings" aria-label="Settings"><Settings size={19} /></button>
    </aside>
  );
}
