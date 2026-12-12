"use client";

import { useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { adminAction, dayOnly, dollars, useAdminData, when } from "@/lib/admin";
import { Badge, Block, Drawer, Empty, ErrorBox, KV, Notes, PageHeader, Pager, SearchInput, Table, td } from "@/components/admin/ui";
import { btnGhost, btnPrimary, cardCls, inputCls } from "@/lib/ui";

type Row = { id: string; name: string; category: string | null; status: string; phone: string | null; ownerName: string | null; createdAt: string; sales: number; valueCents: number; customers: number; lastSaleAt: string | null; plan: string | null };
type Detail = {
  id: string; name: string; category: string | null; status: string; phone: string | null; whatsapp: string | null; email: string | null; address: string | null;
  createdAt: string; backpayRateBps: number; backpayExpiryDays: number; ownerName: string | null; ownerPhone: string | null;
  subscription: { plan: string; status: string; amountCents: number; currency: string; endsAt: string | null } | null;
  documents: { id: string; type: string; fileName: string; path: string; status: string; note: string | null; at: string }[];
  stats: { sales: number; salesCents: number; sales30: number; sales30Cents: number; customers: number; returning: number; backpayIssuedCents: number; backpayLiabilityCents: number; activeOffers: number; redemptions: number };
  recent: { id: string; receiptNo: string; totalCents: number; at: string }[];
  notes: { id: string; note: string; at: string; author: string }[];
};
const SIZE = 25;
const DOC_LABEL: Record<string, string> = { business_registration: "Business registration", owner_id: "Owner's ID", proof_of_address: "Proof of address", tax_clearance: "Tax clearance" };

function MerchantDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { data: m, error, reload } = useAdminData<Detail>("admin_merchant_detail", { p_id: id });
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function setStatus(status: string) {
    if (!window.confirm(`Change this merchant to "${status}"? This is recorded in the audit log.`)) return;
    setBusy(true);
    const e = await adminAction("admin_set_merchant_status", { p_id: id, p_status: status, p_reason: reason || null });
    setBusy(false);
    if (e) return setMsg(e);
    setMsg("");
    setReason("");
    reload();
    onChanged();
  }
  async function review(docId: string, status: "approved" | "rejected") {
    const note = status === "rejected" ? window.prompt("Why is this document rejected?") : null;
    if (status === "rejected" && !note) return;
    const e = await adminAction("review_merchant_document", { p_id: docId, p_status: status, p_note: note });
    if (e) return setMsg(e);
    setMsg("");
    reload();
    onChanged();
  }
  async function open(path: string) {
    const { data, error: e } = await createClient().storage.from("merchant-documents").createSignedUrl(path, 60);
    if (e || !data) return setMsg(e?.message ?? "Could not open the file.");
    window.open(data.signedUrl, "_blank", "noopener");
  }

  return (
    <Drawer open title={m?.name ?? "Merchant"} onClose={onClose}>
      <ErrorBox text={error} />
      {!m ? <p className="text-sm text-muted">Loading…</p> : (
        <>
          <p className="mb-4 flex items-center gap-2"><Badge v={m.status} /><span className="text-xs text-muted">Registered {dayOnly(m.createdAt)}</span></p>
          <Block title="Business">
            <dl>
              <KV label="Category" value={m.category} />
              <KV label="Owner" value={[m.ownerName, m.ownerPhone].filter(Boolean).join(" · ")} />
              <KV label="Phone / WhatsApp" value={[m.phone, m.whatsapp].filter(Boolean).join(" · ")} />
              <KV label="Email" value={m.email} />
              <KV label="Address" value={m.address} />
              <KV label="BackPay" value={`${m.backpayRateBps / 100}% · expires after ${m.backpayExpiryDays} days`} />
              <KV label="Subscription" value={m.subscription ? `${m.subscription.plan} (${m.subscription.status}) · ${dollars(m.subscription.amountCents)}` : "No plan"} />
            </dl>
          </Block>
          <Block title="Performance">
            <dl>
              <KV label="Sales (all time)" value={`${m.stats.sales} · ${dollars(m.stats.salesCents)}`} />
              <KV label="Sales (last 30 days)" value={`${m.stats.sales30} · ${dollars(m.stats.sales30Cents)}`} />
              <KV label="Customers / returning" value={`${m.stats.customers} / ${m.stats.returning}`} />
              <KV label="BackPay issued" value={dollars(m.stats.backpayIssuedCents)} />
              <KV label="BackPay owed to customers" value={dollars(m.stats.backpayLiabilityCents)} />
              <KV label="Active offers / redemptions" value={`${m.stats.activeOffers} / ${m.stats.redemptions}`} />
            </dl>
          </Block>
          <Block title="Verification documents">
            {m.documents.length === 0 ? <p className="text-sm text-muted">No documents uploaded.</p> : (
              <ul className="space-y-2">
                {m.documents.map((d) => (
                  <li key={d.id} className="rounded-xl border border-sage/60 p-3 text-sm">
                    <p className="font-medium">{DOC_LABEL[d.type] ?? d.type} <Badge v={d.status} /></p>
                    <button type="button" className="underline" onClick={() => open(d.path)}>{d.fileName}</button>
                    <span className="text-xs text-muted"> · {dayOnly(d.at)}</span>
                    {d.note && <p className="text-xs text-red-700">Reason: {d.note}</p>}
                    {d.status === "submitted" && (
                      <p className="mt-2 flex gap-2">
                        <button type="button" className={btnPrimary + " !py-1 text-xs"} onClick={() => review(d.id, "approved")}>Approve</button>
                        <button type="button" className={btnGhost + " !py-1 text-xs"} onClick={() => review(d.id, "rejected")}>Reject</button>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title="Recent transactions">
            {m.recent.length === 0 ? <p className="text-sm text-muted">No sales yet.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">
                {m.recent.map((r) => <li key={r.id} className="flex justify-between py-1.5"><span>{r.receiptNo} · {when(r.at)}</span><span className="font-medium">{dollars(r.totalCents)}</span></li>)}
              </ul>
            )}
          </Block>
          <Block title="Decision">
            <input className={inputCls} placeholder="Reason (required to reject or suspend)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
            <div className="mt-2 flex flex-wrap gap-2">
              {m.status === "pending" && <><button className={btnPrimary} disabled={busy} onClick={() => setStatus("active")}>Approve</button><button className={btnGhost} disabled={busy} onClick={() => setStatus("closed")}>Reject</button></>}
              {m.status === "active" && <button className={btnGhost} disabled={busy} onClick={() => setStatus("suspended")}>Suspend</button>}
              {m.status === "suspended" && <><button className={btnPrimary} disabled={busy} onClick={() => setStatus("active")}>Reactivate</button><button className={btnGhost} disabled={busy} onClick={() => setStatus("closed")}>Close permanently</button></>}
              {m.status === "closed" && <p className="text-sm text-muted">This merchant is closed.</p>}
            </div>
            <ErrorBox text={msg} />
          </Block>
          <Notes entity="merchant" id={m.id} notes={m.notes} onAdded={reload} />
        </>
      )}
    </Drawer>
  );
}

export default function AdminMerchantsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(0); }, []);
  const { data, error, loading, reload } = useAdminData<{ total: number; rows: Row[] }>("admin_merchants", { p_search: search, p_status: status, p_limit: SIZE, p_offset: page * SIZE });

  return (
    <div>
      <PageHeader title="Merchants" note="Approve applications, suspend or reactivate, and watch performance." />
      <ErrorBox text={error} />
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchInput value={search} onChange={onSearch} placeholder="Search name, email or phone" />
        <select className={inputCls + " sm:max-w-[10rem]"} value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} aria-label="Filter by status">
          <option value="">All statuses</option><option value="pending">Pending</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="closed">Closed</option>
        </select>
      </div>
      <div className={cardCls + " !p-0"}>
        <Table head={["Business", "Status", "Owner", "Sales", "Value", "Customers", "Last sale", "Plan"]}>
          {(data?.rows ?? []).map((r) => (
            <tr key={r.id} className="cursor-pointer hover:bg-surface-alt/60" onClick={() => setOpen(r.id)}>
              <td className={td}><button type="button" className="text-left font-medium underline" onClick={() => setOpen(r.id)}>{r.name}</button><br /><span className="text-xs text-muted">{r.category}</span></td>
              <td className={td}><Badge v={r.status} /></td>
              <td className={td}>{r.ownerName ?? "-"}</td>
              <td className={td}>{r.sales}</td>
              <td className={td}>{dollars(r.valueCents)}</td>
              <td className={td}>{r.customers}</td>
              <td className={td}>{r.lastSaleAt ? dayOnly(r.lastSaleAt) : "-"}</td>
              <td className={td}>{r.plan ?? "None"}</td>
            </tr>
          ))}
        </Table>
        {!loading && data && data.rows.length === 0 && <Empty text="No merchants match." />}
        <Pager total={data?.total ?? 0} page={page} size={SIZE} onPage={setPage} />
      </div>
      {open && <MerchantDrawer key={open} id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  );
}
