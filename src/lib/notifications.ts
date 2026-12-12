import { createClient } from "@/lib/supabase/client";

export type NotifKind =
  | "earned"
  | "receipt"
  | "entry"
  | "win"
  | "winner_announced"
  | "offer"
  | "announcement";

export type Notif = {
  id: string;
  kind: NotifKind;
  title: string;
  detail: string | null;
  amountCents: number | null;
  at: string;
  read: boolean;
  popped: boolean;
  merchantName: string | null;
};

export type NotifPrefs = {
  popups: boolean;
  rewards: boolean;
  offers: boolean;
  announcements: boolean;
};

export type NotifState = {
  customerId: string;
  prefs: NotifPrefs;
  unread: number;
  items: Notif[];
};

export async function fetchNotifications(): Promise<NotifState | null> {
  const { data, error } = await createClient().rpc("my_notifications");
  if (error) throw new Error(error.message);
  return (data as NotifState | null) ?? null;
}

export async function markRead(ids?: string[]) {
  const { error } = await createClient().rpc("mark_notifications_read", {
    p_ids: ids ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function markPopped(ids: string[]) {
  if (!ids.length) return;
  const { error } = await createClient().rpc("mark_notifications_popped", { p_ids: ids });
  if (error) throw new Error(error.message);
}

export async function savePrefs(p: NotifPrefs) {
  const { error } = await createClient().rpc("set_notification_prefs", {
    p_popups: p.popups,
    p_rewards: p.rewards,
    p_offers: p.offers,
    p_announcements: p.announcements,
  });
  if (error) throw new Error(error.message);
}

// Where tapping a notification takes the customer.
export function destinationFor(kind: NotifKind): string {
  switch (kind) {
    case "earned":
      return "/app/backpay";
    case "receipt":
      return "/app/purchases";
    case "entry":
    case "win":
    case "winner_announced":
      return "/app/golddrop";
    case "offer":
      return "/app/prices";
    default:
      return "/app/engagement";
  }
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "Just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Africa/Harare",
  });
}
