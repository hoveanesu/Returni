import { usd } from "@/lib/format";

export type Overview = {
  name: string | null;
  phone: string;
  memberSince: string;
  backpayCents: number;
  goldDropEntries: number;
  nextDrawAt: string | null;
  recent: {
    kind: "purchase" | "backpay";
    title: string;
    amountCents: number;
    at: string;
  }[];
};

export type Purchase = {
  receiptNo: string;
  merchantName: string;
  totalCents: number;
  discountCents: number;
  at: string;
  earnedCents: number;
  redeemedCents: number;
  reversed: boolean;
  items: { name: string; qty: number; unitCents: number }[];
};

export type BackPayData = {
  balanceCents: number;
  earnedCents: number;
  redeemedCents: number;
  merchants: {
    merchantId: string;
    merchantName: string;
    balanceCents: number;
    earnedCents: number;
    redeemedCents: number;
  }[];
  history: {
    kind: string;
    merchantName: string;
    description: string | null;
    amountCents: number;
    at: string;
    expiresAt: string | null;
  }[];
};

export type PriceOffer = {
  offerId: string;
  merchantId: string;
  merchantName: string;
  product: string;
  category: string;
  standardCents: number;
  returniCents: number;
  backpayCents: number;
  balanceCents: number;
  purchases: number;
  eligibility: string;
  endsAt: string | null;
  left: number | null;
  status: "ready" | "needs_backpay" | "needs_purchases";
};

export type Leaderboard = {
  me: { rank: number | null; earnedCents: number; visible: boolean };
  top: { rank: number; name: string; earnedCents: number; isMe: boolean }[];
  participants: number;
};

export type GoldDropData = {
  nextDrawAt: string | null;
  thisDrawEntries: number;
  participants: number;
  totalEntries: number;
  entries: {
    receiptNo: string | null;
    merchantName: string;
    amountCents: number | null;
    at: string;
    drawAt: string;
    status: "In next draw" | "Drawn" | "Void";
  }[];
  winners: {
    drawAt: string;
    prize: string;
    prizeValueCents: number | null;
    name: string;
    isMe: boolean;
    status: string | null;
  }[];
};

export type Engagement = {
  inviteCode: string;
  invite: { used: number; perWeek: number; drawAt: string | null };
  promotions: {
    id: string;
    merchantName: string;
    name: string;
    type: "BackPay Boost" | "Limited-time discount";
    boostPct: number | null;
    discountPct: number | null;
    products: string;
    endsOn: string;
  }[];
  notifications: {
    kind: "earned" | "expiring" | "win" | "offer";
    title: string;
    detail: string;
    amountCents: number | null;
    at: string;
  }[];
};

export function firstName(name: string | null | undefined): string {
  return name ? name.trim().split(/\s+/)[0] : "";
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "R";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const TZ = "Africa/Harare";

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
  });
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function monthYear(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: TZ,
    month: "short",
    year: "numeric",
  });
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function signedUsd(cents: number): string {
  return (cents < 0 ? "-" : "+") + usd(Math.abs(cents));
}
