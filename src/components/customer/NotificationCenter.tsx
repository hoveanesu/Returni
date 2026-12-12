"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Megaphone,
  Receipt,
  Tag,
  Ticket,
  Trophy,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fmtDateTime, usd } from "@/lib/format";
import {
  destinationFor,
  fetchNotifications,
  markPopped,
  markRead,
  savePrefs,
  timeAgo,
  type Notif,
  type NotifKind,
  type NotifPrefs,
  type NotifState,
} from "@/lib/notifications";

const ICONS: Record<NotifKind, LucideIcon> = {
  earned: Wallet,
  receipt: Receipt,
  entry: Ticket,
  win: Trophy,
  winner_announced: Trophy,
  offer: Tag,
  announcement: Megaphone,
};

const POPUP_WINDOW_MS = 30 * 60 * 1000; // older than this: kept in the centre, no pop-up
const TOAST_MS = 8000;
const POLL_MS = 60000; // safety net if the live connection drops

function amountText(n: Notif): string | null {
  if (n.amountCents == null) return null;
  return (n.kind === "earned" ? "+" : "") + usd(n.amountCents);
}

function subtitle(n: Notif): string | null {
  if (n.kind === "announcement") {
    return [n.merchantName, n.detail].filter(Boolean).join(" · ") || null;
  }
  return n.detail;
}

function Toast({ n, onDismiss, onOpen }: { n: Notif; onDismiss: () => void; onOpen: () => void }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(onDismiss, TOAST_MS);
    return () => clearTimeout(t);
  }, [paused, onDismiss]);
  const Icon = ICONS[n.kind];
  const amount = amountText(n);
  const sub = subtitle(n);
  return (
    <div
      className="rtn-toast pointer-events-auto flex items-start gap-3 rounded-2xl border border-sage/60 bg-white p-3 shadow-lg"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-green/10 text-brand-green">
        <Icon size={18} aria-hidden="true" />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="block text-sm font-semibold leading-snug">{n.title}</span>
        {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
        <time
          dateTime={n.at}
          title={fmtDateTime(n.at)}
          className="mt-0.5 block text-[11px] text-muted"
        >
          {timeAgo(n.at)}
        </time>
      </button>
      {amount && <span className="shrink-0 text-sm font-bold text-brand-green">{amount}</span>}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="-mr-1 shrink-0 rounded-full p-1 text-muted hover:bg-surface-alt"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function PrefRow({
  label,
  note,
  on,
  onChange,
}: {
  label: string;
  note: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 py-2">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{note}</span>
      </span>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-[var(--color-brand-green)]"
      />
    </label>
  );
}

export default function NotificationCenter() {
  const router = useRouter();
  const [state, setState] = useState<NotifState | null>(null);
  const [toasts, setToasts] = useState<Notif[]>([]);
  const [open, setOpen] = useState(false);
  const [unreadIds, setUnreadIds] = useState<Set<string>>(new Set());
  const [prefsError, setPrefsError] = useState("");
  const handled = useRef<Set<string>>(new Set()); // ids already popped this session

  const refresh = useCallback(async () => {
    let s: NotifState | null;
    try {
      s = await fetchNotifications();
    } catch {
      return; // stay quiet: the next refresh will try again
    }
    if (!s) return;
    setState(s);
    const fresh = s.items.filter((n) => !n.popped && !handled.current.has(n.id));
    if (!fresh.length) return;
    fresh.forEach((n) => handled.current.add(n.id));
    // Mark them as handled for good so they never pop up again, on any device.
    markPopped(fresh.map((n) => n.id)).catch(() => {});
    if (!s.prefs.popups) return;
    const recent = fresh.filter((n) => Date.now() - new Date(n.at).getTime() < POPUP_WINDOW_MS);
    if (recent.length) setToasts((t) => [...t, ...recent.slice(0, 5).reverse()]);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Live updates: Supabase tells us the moment a notification row is created.
  const customerId = state?.customerId;
  useEffect(() => {
    if (!customerId) return;
    const supabase = createClient();
    let t: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel("customer-notifications-" + customerId)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "customer_notifications",
          filter: "customer_id=eq." + customerId,
        },
        () => {
          clearTimeout(t);
          t = setTimeout(refresh, 300);
        }
      )
      .subscribe();
    return () => {
      clearTimeout(t);
      supabase.removeChannel(channel);
    };
  }, [customerId, refresh]);

  // Safety net: check again every minute and when the customer returns to the app.
  useEffect(() => {
    const tick = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const dismiss = useCallback((id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  function openPanel() {
    if (!state) return;
    setUnreadIds(new Set(state.items.filter((n) => !n.read).map((n) => n.id)));
    setOpen(true);
    if (state.unread > 0) {
      markRead().catch(() => {});
      setState({ ...state, unread: 0, items: state.items.map((n) => ({ ...n, read: true })) });
    }
  }

  function go(n: Notif) {
    setOpen(false);
    dismiss(n.id);
    router.push(destinationFor(n.kind));
  }

  function changePref(key: keyof NotifPrefs, value: boolean) {
    if (!state) return;
    const before = state.prefs;
    const next = { ...before, [key]: value };
    setState({ ...state, prefs: next });
    setPrefsError("");
    savePrefs(next).catch(() => {
      setState((s) => (s ? { ...s, prefs: before } : s));
      setPrefsError("Could not save that setting. Please try again.");
    });
  }

  if (!state) return null;
  const unread = state.unread;
  const visible = toasts.slice(0, 2); // the rest wait their turn

  return (
    <>
      <style>{`@media (prefers-reduced-motion: no-preference){@keyframes rtn-toast-in{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}.rtn-toast{animation:rtn-toast-in .25s ease-out}}`}</style>

      {/* Bell, sitting in the header */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-30">
        <div className="mx-auto flex max-w-md justify-end px-4 pt-2">
          <button
            type="button"
            onClick={() => (open ? setOpen(false) : openPanel())}
            aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
            aria-expanded={open}
            className="pointer-events-auto relative flex h-9 w-9 items-center justify-center rounded-full text-brand-navy hover:bg-surface-alt"
          >
            <Bell size={22} aria-hidden="true" />
            {unread > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Pop-ups appear by themselves */}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 top-14 z-40">
        <div className="mx-auto flex max-w-md flex-col gap-2 px-4">
          {visible.map((n) => (
            <Toast key={n.id} n={n} onDismiss={() => dismiss(n.id)} onOpen={() => go(n)} />
          ))}
        </div>
      </div>

      {/* Notification centre */}
      {open && (
        <>
          <button
            type="button"
            aria-label="Close notifications"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 cursor-default bg-black/10"
          />
          <div className="fixed inset-x-0 top-14 z-40 px-4">
            <div
              role="dialog"
              aria-label="Notifications"
              className="mx-auto max-h-[75vh] max-w-md overflow-y-auto rounded-2xl border border-sage/60 bg-white p-4 shadow-xl"
            >
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-base font-semibold">Notifications</h2>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="rounded-full p-1 text-muted hover:bg-surface-alt"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              {state.items.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted">
                  Nothing yet. Purchases, BackPay, Gold Drop and offers will show up here.
                </p>
              ) : (
                <ul className="divide-y divide-sage/40">
                  {state.items.map((n) => {
                    const Icon = ICONS[n.kind];
                    const amount = amountText(n);
                    const sub = subtitle(n);
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => go(n)}
                          className="flex w-full items-start gap-3 py-3 text-left"
                        >
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-green/10 text-brand-green">
                            <Icon size={16} aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 text-sm font-semibold leading-snug">
                              {n.title}
                              {unreadIds.has(n.id) && (
                                <span aria-label="New" className="h-2 w-2 rounded-full bg-brand-green" />
                              )}
                            </span>
                            {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
                            <time
                              dateTime={n.at}
                              title={fmtDateTime(n.at)}
                              className="block text-[11px] text-muted"
                            >
                              {timeAgo(n.at)}
                            </time>
                          </span>
                          {amount && (
                            <span className="shrink-0 text-sm font-bold text-brand-green">{amount}</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-3 border-t border-sage/40 pt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  What you hear about
                </h3>
                <PrefRow
                  label="Pop-ups"
                  note="Small alerts while you use the app"
                  on={state.prefs.popups}
                  onChange={(v) => changePref("popups", v)}
                />
                <PrefRow
                  label="BackPay and Gold Drop"
                  note="Rewards, entries and results"
                  on={state.prefs.rewards}
                  onChange={(v) => changePref("rewards", v)}
                />
                <PrefRow
                  label="RETURNi Prices"
                  note="New offers from your shops"
                  on={state.prefs.offers}
                  onChange={(v) => changePref("offers", v)}
                />
                <PrefRow
                  label="Shop announcements"
                  note="Important news from your shops"
                  on={state.prefs.announcements}
                  onChange={(v) => changePref("announcements", v)}
                />
                <p className="mt-1 text-[11px] text-muted">
                  Purchase confirmations and prizes you win are always sent.
                </p>
                {prefsError && (
                  <p role="alert" className="mt-1 text-xs text-red-700">
                    {prefsError}
                  </p>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
