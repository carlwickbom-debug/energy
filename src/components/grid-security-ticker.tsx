"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { getNoticeSignature, type GridNoticeDigest, type GridSecurityNotice } from "@/lib/grid-notices";

const REFRESH_INTERVAL_MS = 60_000;
const DISMISS_STORAGE_KEY = "nordic-grid-dismissed-notice-signature";
const DISMISS_EVENT = "nordic-grid-dismiss-change";

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function subscribeDismissed(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(DISMISS_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(DISMISS_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getDismissedSnapshot(): string | null {
  try {
    return window.sessionStorage.getItem(DISMISS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeDismissedSignature(signature: string): void {
  try {
    window.sessionStorage.setItem(DISMISS_STORAGE_KEY, signature);
    window.dispatchEvent(new Event(DISMISS_EVENT));
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

export function GridSecurityTicker() {
  const [digest, setDigest] = useState<GridNoticeDigest | null>(null);
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [paused, setPaused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedNoticeId, setSelectedNoticeId] = useState<string | null>(null);

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );
  const dismissedSignature = useSyncExternalStore(
    subscribeDismissed,
    getDismissedSnapshot,
    () => null,
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const fetchDigest = () => {
      fetch("/api/energy/notices", { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          const body = (await response.json().catch(() => null)) as
            | (GridNoticeDigest & { dataStatus?: string })
            | null;
          if (!active) return;
          if (response.ok && body?.status === "ok" && body?.dataStatus === "live") {
            setDigest(body);
            setFeedState("live");
          } else {
            setFeedState("unavailable");
          }
        })
        .catch(() => {
          if (active && !controller.signal.aborted) {
            setFeedState("unavailable");
          }
        });
    };

    fetchDigest();
    const interval = window.setInterval(fetchDigest, REFRESH_INTERVAL_MS);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, [reloadNonce]);

  const notices = useMemo(() => digest?.notices ?? [], [digest]);
  const signature = getNoticeSignature(notices);

  if (feedState === "live" && signature && dismissedSignature === signature) {
    return null;
  }

  const safeActiveIndex = notices.length > 0 ? activeIndex % notices.length : 0;
  const selectedNotice: GridSecurityNotice | null =
    notices.find((n) => n.id === selectedNoticeId) ?? null;
  const focusedNotice = notices[safeActiveIndex] ?? notices[0] ?? null;
  const isStreamingMode =
    feedState === "live" && notices.length > 1 && !paused && !reducedMotion && !selectedNotice;

  const alertLevel =
    feedState === "unavailable"
      ? "unavailable"
      : feedState === "loading"
        ? "loading"
        : (digest?.alertLevel ?? "nominal");

  const statusTagText =
    alertLevel === "critical"
      ? "CRITICAL"
      : alertLevel === "urgent"
        ? "URGENT"
        : alertLevel === "advisory"
          ? "REMIT"
          : alertLevel === "unavailable"
            ? "FEED DOWN"
            : alertLevel === "loading"
              ? "SYNCING"
              : "NOMINAL";

  const stepNotice = (delta: -1 | 1) => {
    if (notices.length === 0) return;
    const nextIdx = (safeActiveIndex + delta + notices.length) % notices.length;
    setActiveIndex(nextIdx);
    setPaused(true);
    if (selectedNoticeId) {
      setSelectedNoticeId(notices[nextIdx]?.id ?? null);
    }
  };

  const toggleNoticeDetails = (notice: GridSecurityNotice, index: number) => {
    setActiveIndex(index);
    setSelectedNoticeId((current) => (current === notice.id ? null : notice.id));
  };

  const trackDurationSeconds = Math.max(24, notices.length * 10);

  return (
    <section
      className={`ticker-banner level-${alertLevel}`}
      aria-label="Live grid security notices"
    >
      <div className="ticker-bar">
        <div className="ticker-lead">
          <span className={`ticker-tag level-${alertLevel}`}>
            {alertLevel === "nominal" ? (
              <ShieldCheck size={12} aria-hidden="true" />
            ) : (
              <AlertTriangle size={12} aria-hidden="true" />
            )}
            <span>{statusTagText}</span>
          </span>
          <span className="ticker-heading">GRID SECURITY</span>
          {digest?.frequencyHz != null && (
            <span className="ticker-freq font-mono tabular-nums" title="Live Nordic synchronous grid frequency">
              {digest.frequencyHz.toFixed(3)} Hz
            </span>
          )}
        </div>

        <div className={`ticker-viewport${isStreamingMode ? " is-streaming" : ""}`}>
          {feedState === "loading" ? (
            <p className="ticker-static-copy">Checking live REMIT UMM and Statnett grid security feeds…</p>
          ) : feedState === "unavailable" ? (
            <p className="ticker-static-copy">
              Live REMIT UMM and Statnett grid security feed temporarily unavailable.
            </p>
          ) : notices.length === 0 ? (
            <p className="ticker-static-copy">
              All monitored Nordic &amp; Baltic corridors nominal · Zero urgent REMIT security notices.
            </p>
          ) : isStreamingMode ? (
            <div
              className="ticker-marquee"
              style={{ animationDuration: `${trackDurationSeconds}s` }}
            >
              {[0, 1].map((copyIndex) => (
                <div
                  key={copyIndex}
                  className="ticker-track-group"
                  aria-hidden={copyIndex === 1 || undefined}
                >
                  {notices.map((notice, index) => (
                    <button
                      key={`${copyIndex}-${notice.id}`}
                      type="button"
                      tabIndex={copyIndex === 1 ? -1 : 0}
                      className={`ticker-item urgency-${notice.urgency}`}
                      onClick={() => toggleNoticeDetails(notice, index)}
                      aria-expanded={selectedNoticeId === notice.id}
                    >
                      <span className={`ticker-code urgency-${notice.urgency}`}>{notice.code}</span>
                      <span className="ticker-headline">{notice.headline}</span>
                      <span className="ticker-sep" aria-hidden="true">·</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            focusedNotice && (
              <button
                type="button"
                className={`ticker-item single urgency-${focusedNotice.urgency}`}
                onClick={() => toggleNoticeDetails(focusedNotice, safeActiveIndex)}
                aria-expanded={selectedNoticeId === focusedNotice.id}
              >
                <span className={`ticker-code urgency-${focusedNotice.urgency}`}>
                  {focusedNotice.code}
                </span>
                <span className="ticker-headline">{focusedNotice.headline}</span>
              </button>
            )
          )}
        </div>

        <div className="ticker-controls">
          {feedState === "unavailable" && (
            <button
              type="button"
              className="ticker-ctrl-btn"
              onClick={() => {
                setFeedState("loading");
                setReloadNonce((n) => n + 1);
              }}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}

          {notices.length > 0 && (
            <>
              <span className="ticker-counter font-mono tabular-nums" aria-live="polite">
                {safeActiveIndex + 1}/{notices.length}
              </span>
              {notices.length > 1 && (
                <>
                  <button
                    type="button"
                    className="ticker-icon-btn ticker-prev-btn"
                    aria-label="Previous grid security notice"
                    onClick={() => stepNotice(-1)}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className="ticker-icon-btn"
                    aria-label="Next grid security notice"
                    onClick={() => stepNotice(1)}
                  >
                    <ChevronRight size={13} />
                  </button>
                  <button
                    type="button"
                    className="ticker-icon-btn ticker-pause-btn"
                    aria-label={paused ? "Resume notice ticker" : "Pause notice ticker"}
                    aria-pressed={paused}
                    onClick={() => setPaused((p) => !p)}
                  >
                    {paused ? <Play size={12} /> : <Pause size={12} />}
                  </button>
                </>
              )}
            </>
          )}

          <Link className="ticker-link-btn" href="/dashboards/incidents">
            <span>Incidents</span>
            <ExternalLink size={11} aria-hidden="true" />
          </Link>

          {notices.length > 0 && (
            <button
              type="button"
              className="ticker-icon-btn"
              aria-label="Dismiss grid security ticker"
              onClick={() => {
                setSelectedNoticeId(null);
                writeDismissedSignature(signature);
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {selectedNotice && (
        <div className="ticker-drawer" role="region" aria-label={`Notice details for ${selectedNotice.area}`}>
          <div className="ticker-drawer-main">
            <div className="ticker-drawer-meta">
              <span className={`ticker-code urgency-${selectedNotice.urgency}`}>{selectedNotice.code}</span>
              <strong>{selectedNotice.category}</strong>
              <span>· {selectedNotice.area} ({selectedNotice.country})</span>
              <span>· Operator: {selectedNotice.tso}</span>
              <span className="font-mono tabular-nums">
                · {selectedNotice.startedAt} → {selectedNotice.expectedResolution}
              </span>
            </div>
            <p className="ticker-drawer-summary">{selectedNotice.summary}</p>
          </div>
          <div className="ticker-drawer-actions">
            {selectedNotice.corridorId && (
              <Link
                className="ticker-action-link"
                href={`/?corridor=${encodeURIComponent(selectedNotice.corridorId)}`}
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent("grid-select-corridor", { detail: selectedNotice.corridorId }),
                  );
                  setSelectedNoticeId(null);
                }}
              >
                Inspect {selectedNotice.corridorId}
              </Link>
            )}
            <Link
              className="ticker-action-link primary"
              href={selectedNotice.href}
              onClick={() => setSelectedNoticeId(null)}
            >
              Open Incidents
            </Link>
            {(selectedNotice.category === "Frequency Excursion" ||
              selectedNotice.category === "System Adequacy") && (
              <Link
                className="ticker-action-link"
                href="/dashboards/risk"
                onClick={() => setSelectedNoticeId(null)}
              >
                Risk view
              </Link>
            )}
            <button
              type="button"
              className="ticker-icon-btn"
              aria-label="Close notice details"
              onClick={() => setSelectedNoticeId(null)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
