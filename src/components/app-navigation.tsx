"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  CircleGauge,
  CloudSun,
  Factory,
  Grid3X3,
  LayoutDashboard,
  LogIn,
  LogOut,
  Map,
  Settings,
  UserCheck,
  Zap,
} from "lucide-react";
import { useAuth } from "./auth-provider";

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
  const { user, loading, authError, signInWithGoogle, signOutUser } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);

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
      <div className="mt-auto relative flex flex-col items-center gap-2">
        <button
          type="button"
          className={`nav-icon${user ? " active" : ""}`}
          aria-label={user ? "Account" : "Sign in with Google"}
          title={user?.email ?? "Sign in with Google"}
          disabled={loading}
          onClick={() => {
            if (user) {
              setAccountOpen((open) => !open);
            } else {
              void signInWithGoogle();
            }
          }}
        >
          {user ? <UserCheck size={19} /> : <LogIn size={19} />}
        </button>
        {accountOpen && user && (
          <div className="absolute bottom-12 left-12 z-50 w-56 rounded-lg border border-[#1d2a36] bg-[#111b25] p-3 text-xs text-[#edf3f7] shadow-xl">
            <p className="truncate font-medium">{user.displayName || "Signed in"}</p>
            <p className="truncate text-[#8494a5]">{user.email}</p>
            {authError && <p className="mt-1 text-red-400">{authError}</p>}
            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                void signOutUser();
              }}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded border border-[#1d2a36] bg-[#0d161f] px-2.5 py-1.5 text-xs text-[#edf3f7] hover:bg-[#142636]"
            >
              <LogOut size={14} />
              Sign out
            </button>
          </div>
        )}
        <button type="button" className="nav-icon" aria-label="Settings"><Settings size={19} /></button>
      </div>
    </aside>
  );
}
