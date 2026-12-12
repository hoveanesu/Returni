"use client";

import { useState } from "react";
import { useAdminData, when } from "@/lib/admin";
import { Empty, ErrorBox, PageHeader, Pager, Table, td } from "@/components/admin/ui";
import { cardCls } from "@/lib/ui";

type Data = { total: number; rows: { id: string; action: string; entityType: string; entityId: string | null; actor: string | null; metadata: Record<string, unknown>; at: string }[] };
const SIZE = 50;

export default function AdminAuditPage() {
  const [page, setPage] = useState(0);
  const { data, error, loading } = useAdminData<Data>("admin_audit_list", { p_limit: SIZE, p_offset: page * SIZE });
  return (
    <div>
      <PageHeader title="Audit log" note="Every sensitive admin action is recorded here and cannot be changed from the app." />
      <ErrorBox text={error} />
      <div className={cardCls + " !p-0"}>
        <Table head={["When", "Who", "Action", "On", "Details"]}>
          {(data?.rows ?? []).map((r) => (
            <tr key={r.id}>
              <td className={td}>{when(r.at)}</td>
              <td className={td}>{r.actor ?? "System"}</td>
              <td className={td + " font-medium"}>{r.action.replace(/_/g, " ")}</td>
              <td className={td}>{r.entityType}<br /><span className="font-mono text-[10px] text-muted">{r.entityId?.slice(0, 8)}</span></td>
              <td className={td + " max-w-xs break-words text-xs text-muted"}>{Object.entries(r.metadata ?? {}).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ")}</td>
            </tr>
          ))}
        </Table>
        {!loading && data && data.rows.length === 0 && <Empty text="Nothing recorded yet." />}
        <Pager total={data?.total ?? 0} page={page} size={SIZE} onPage={setPage} />
      </div>
    </div>
  );
}
