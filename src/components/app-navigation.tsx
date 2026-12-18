"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  CircleGauge,
  CloudSun,
  Droplets,
  Factory,
  Flame,
  GitCompareArrows,
  Grid3X3,
  LayoutDashboard,
  LogIn,
  LogOut,
  Map,
  Settings,
  ShieldAlert,
  UserCheck,
  Zap,
} from "lucide-react";
import { formatIsoDateTime } from "@/lib/timestamp-format";
import { useAuth } from "./auth-provider";

const links = [
  { href: "/", label: "Energy overview", icon: LayoutDashboard },
  { href: "/dashboards/generation", label: "Generation", icon: Factory },
  { href: "/dashboards/consumption", label: "Consumption", icon: Flame },
  { href: "/dashboards/markets", label: "Market", icon: CircleGauge },
  { href: "/dashboards/correlations", label: "Correlations", icon: GitCompareArrows },
  { href: "/dashboards/grid", label: "Grid", icon: Grid3X3 },
  { href: "/dashboards/hydro", label: "Hydro", icon: Droplets },
  { href: "/dashboards/assets", label: "Map", icon: Map },
  { href: "/dashboards/weather", label: "Weather", icon: CloudSun },
  { href: "/dashboards/incidents", label: "Activity", icon: Activity },
  { href: "/dashboards/risk", label: "Risk", icon: ShieldAlert },
];

export function AppNavigation() {
  const pathname = usePathname();
  const { user, loading, authError, signInWithGoogle, signOutUser } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dataHealth, setDataHealth] = useState<{
    provider: string;
    dataStatus: string;
    lastUpdate: string | null;
  } | null>(null);

  const loadDataHealth = () => {
    fetch("/api/data-health", { cache: "no-store" })
      .then(async (res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (body && typeof body.provider === "string") {
          setDataHealth({
            provider: body.provider,
            dataStatus: typeof body.dataStatus === "string" ? body.dataStatus : "unknown",
            lastUpdate: typeof body.lastUpdate === "string" ? body.lastUpdate : null,
          });
        }
      })
      .catch(() => undefined);
  };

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
            setSettingsOpen(false);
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
        <button
          type="button"
          className={`nav-icon${settingsOpen ? " active" : ""}`}
          aria-label="Settings"
          aria-expanded={settingsOpen}
          onClick={() => {
            setAccountOpen(false);
            setSettingsOpen((open) => {
              const next = !open;
              if (next) loadDataHealth();
              return next;
            });
          }}
        >
          <Settings size={19} />
        </button>
        {settingsOpen && (
          <div className="absolute bottom-2 left-12 z-50 w-60 rounded-lg border border-[#1d2a36] bg-[#111b25] p-3 text-xs text-[#edf3f7] shadow-xl">
            <p className="mb-2 text-[10px] font-bold tracking-wider text-[#71879a] uppercase">Dashboards</p>
            <div className="flex flex-col gap-1">
              {links.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setSettingsOpen(false)}
                  className="rounded px-2 py-1 text-[#cbd8e3] no-underline hover:bg-[#142636] hover:text-white"
                >
                  {label}
                </Link>
              ))}
            </div>
            <div className="mt-3 border-t border-[#1d2a36] pt-2">
              <p className="mb-1 text-[10px] font-bold tracking-wider text-[#71879a] uppercase">Data health</p>
              {dataHealth ? (
                <div className="space-y-0.5 text-[11px] text-[#9cb0c2]">
                  <div className="flex justify-between gap-2">
                    <span className="truncate">{dataHealth.provider}</span>
                    <strong className="text-[#edf3f7] uppercase">{dataHealth.dataStatus}</strong>
                  </div>
                  {dataHealth.lastUpdate && (
                    <div className="truncate text-[10px] text-[#71879a] tabular-nums">
                      {formatIsoDateTime(dataHealth.lastUpdate, {
                        includeSeconds: true,
                        utcSuffix: true,
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-[#71879a]">Checking source health…</p>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
