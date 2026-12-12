"use client";

import Link from "next/link";
import { adminAction, useAdminData, when } from "@/lib/admin";
import { Badge, Empty, ErrorBox, PageHeader } from "@/components/admin/ui";
import { btnGhost, cardCls } from "@/lib/ui";
import { useState } from "react";

type Req = { id: string; merchant: string; merchantId: string; category: string; message: string; status: string; at: string; from: string | null };

export default function AdminSupportPage() {
  const [filter, setFilter] = useState("open");
  const { data, error, reload } = useAdminData<Req[]>("admin_support_requests", { p_status: filter === "all" ? "" : filter });
  const [msg, setMsg] = useState("");
  async function set(id: string, status: string) {
    const e = await adminAction("admin_set_support_status", { p_id: id, p_status: status });
    if (e) return setMsg(e);
    setMsg("");
    reload();
  }
  return (
    <div>
      <PageHeader title="Support requests" note="Problems and questions sent by merchants from My Business." />
      <ErrorBox text={error || msg} />
      <div className="mb-3 flex gap-2">
        {["open", "in_progress", "resolved", "all"].map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${filter === f ? "border-brand-green bg-brand-green text-white" : "border-sage/60 bg-white"}`}>{f.replace("_", " ")}</button>
        ))}
      </div>
      <div className="space-y-3">
        {(data ?? []).map((r) => (
          <div key={r.id} className={cardCls}>
            <p className="flex flex-wrap items-center gap-2 text-sm"><b>{r.merchant}</b> <Badge v={r.status} /> <span className="text-xs capitalize text-muted">{r.category} · {r.from ?? "Merchant"} · {when(r.at)}</span></p>
            <p className="mt-2 whitespace-pre-wrap text-sm">{r.message}</p>
            <p className="mt-3 flex flex-wrap gap-2">
              <Link className={btnGhost + " !py-1 text-xs"} href="/admin/merchants">Open merchants</Link>
              {r.status !== "in_progress" && r.status !== "resolved" && <button className={btnGhost + " !py-1 text-xs"} onClick={() => set(r.id, "in_progress")}>Mark in progress</button>}
              {r.status !== "resolved" && <button className={btnGhost + " !py-1 text-xs"} onClick={() => set(r.id, "resolved")}>Mark resolved</button>}
            </p>
          </div>
        ))}
        {data && data.length === 0 && <Empty text="No requests here." />}
      </div>
    </div>
  );
}
