import { createClient } from "./client";
import { normalizeZwPhone } from "@/lib/phone";

export type DocType = "business_registration" | "owner_id" | "proof_of_address" | "tax_clearance";

// What a merchant is asked to provide. Change this list (and the matching check in
// the database) if the requirements change.
export const DOC_TYPES: { type: DocType; label: string; required: boolean; hint: string }[] = [
  { type: "business_registration", label: "Business registration or trading licence", required: true, hint: "Certificate, trading licence or council permit" },
  { type: "owner_id", label: "Owner's ID", required: true, hint: "National ID or passport of the account owner" },
  { type: "proof_of_address", label: "Proof of business address", required: true, hint: "Lease, utility bill or similar" },
  { type: "tax_clearance", label: "Tax clearance (optional)", required: false, hint: "ZIMRA tax clearance, if you have one" },
];

export type DocRow = {
  id: string;
  type: DocType;
  fileName: string;
  path: string;
  status: "submitted" | "approved" | "rejected";
  note: string | null;
  at: string;
  reviewedAt: string | null;
};

export type ProfileData = {
  role: "owner" | "manager" | "staff";
  status: "pending" | "active" | "suspended" | "closed";
  memberSince: string;
  owner: { fullName: string | null; phone: string | null; email: string | null };
  subscription: {
    plan: string;
    status: string;
    amountCents: number;
    currency: string;
    startsAt: string | null;
    endsAt: string | null;
  } | null;
  documents: DocRow[];
  activeOffers: number;
  openRequests: number;
};

export async function fetchProfileData(merchantId: string): Promise<ProfileData> {
  const { data, error } = await createClient().rpc("merchant_profile_data", {
    p_merchant_id: merchantId,
  });
  if (error) throw new Error(error.message);
  return data as ProfileData;
}

// ---------- validation (also enforced again in the database) ----------
export function validateOwner(name: string, phone: string): string | null {
  const n = name.trim();
  if (n.length < 2 || n.length > 80) return "Enter the owner's full name (2 to 80 characters).";
  if (!/^[\p{L}][\p{L}\p{M}' .-]*$/u.test(n)) return "The name can only contain letters, spaces, apostrophes, dots and hyphens.";
  if (!normalizeZwPhone(phone)) return "Enter a valid Zimbabwe mobile number, for example 0771234567.";
  return null;
}

export function validatePassword(current: string, next: string, confirm: string): string | null {
  if (!current) return "Enter your current password.";
  if (next.length < 8) return "The new password must be at least 8 characters.";
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return "Use at least one letter and one number.";
  if (next === current) return "The new password must be different from the current one.";
  if (next !== confirm) return "The new passwords do not match.";
  return null;
}

export async function updateOwner(name: string, phone: string) {
  const err = validateOwner(name, phone);
  if (err) throw new Error(err);
  const { error } = await createClient().rpc("update_owner_details", {
    p_full_name: name.trim(),
    p_phone: normalizeZwPhone(phone),
  });
  if (error) throw new Error(error.message);
}

// Confirms the current password first, so a borrowed open session cannot change it.
export async function changePassword(email: string, current: string, next: string, confirm: string) {
  const err = validatePassword(current, next, confirm);
  if (err) throw new Error(err);
  const supabase = createClient();
  const check = await supabase.auth.signInWithPassword({ email, password: current });
  if (check.error) throw new Error("Your current password is not correct.");
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) throw new Error(error.message);
}

// ---------- documents ----------
const MAX_BYTES = 5 * 1024 * 1024;
const OK_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

export function validateDocument(file: File): string | null {
  if (!OK_TYPES[file.type]) return "Upload a PDF, JPG or PNG file.";
  if (file.size > MAX_BYTES) return "The file is larger than 5 MB.";
  if (file.size === 0) return "That file is empty.";
  return null;
}

export async function uploadDocument(merchantId: string, type: DocType, file: File) {
  const err = validateDocument(file);
  if (err) throw new Error(err);
  const supabase = createClient();
  const path = `${merchantId}/${type}-${Date.now()}.${OK_TYPES[file.type]}`;
  const up = await supabase.storage
    .from("merchant-documents")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(up.error.message);
  const { error } = await supabase.rpc("register_merchant_document", {
    p_merchant_id: merchantId,
    p_doc_type: type,
    p_file_name: file.name.slice(0, 200),
    p_path: path,
  });
  if (error) throw new Error(error.message);
}

export async function documentLink(path: string): Promise<string> {
  const { data, error } = await createClient()
    .storage.from("merchant-documents")
    .createSignedUrl(path, 60);
  if (error || !data) throw new Error(error?.message ?? "Could not open the file.");
  return data.signedUrl;
}

// ---------- support ----------
export const SUPPORT_CATEGORIES = [
  { value: "problem", label: "Report a problem" },
  { value: "question", label: "Ask a question" },
  { value: "billing", label: "Billing or subscription" },
  { value: "verification", label: "Verification" },
  { value: "account", label: "My account" },
] as const;

export async function submitSupport(merchantId: string, category: string, message: string) {
  const m = message.trim();
  if (m.length < 10) throw new Error("Please write at least 10 characters.");
  if (m.length > 1000) throw new Error("Please keep it under 1000 characters.");
  const { error } = await createClient().rpc("submit_support_request", {
    p_merchant_id: merchantId,
    p_category: category,
    p_message: m,
  });
  if (error) throw new Error(error.message);
}
