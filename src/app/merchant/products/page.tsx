"use client";

import { useEffect, useState, type FormEvent } from "react";
import { usd } from "@/lib/format";
import { fetchProducts, saveProduct, type DbProduct } from "@/lib/supabase/products";
import { btnGhost, btnPrimary, cardCls, inputCls } from "@/lib/ui";

export default function ProductsPage() {
  const [products, setProducts] = useState<DbProduct[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = () =>
    fetchProducts()
      .then(setProducts)
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    load();
  }, []);

  function reset() {
    setEditing(null);
    setName("");
    setCategory("");
    setPrice("");
  }

  async function store(
    id: string | null,
    p: { name: string; category: string; priceCents: number; active: boolean }
  ) {
    setError("");
    setSaving(true);
    try {
      await saveProduct(id, p);
      reset();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const priceCents = Math.round(parseFloat(price) * 100);
    if (!name.trim() || !Number.isFinite(priceCents) || priceCents <= 0) {
      setError("Enter a name and a price above zero.");
      return;
    }
    store(editing, {
      name: name.trim(),
      category: category.trim() || "General",
      priceCents,
      active: products?.find((p) => p.id === editing)?.active ?? true,
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Products</h1>
        <p className="text-sm text-muted">What you sell. These appear on Record Sale.</p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <form onSubmit={submit} className={`${cardCls} flex flex-wrap items-end gap-3`}>
        <label className="min-w-[160px] flex-1 text-sm font-medium">
          Name
          <input className={`${inputCls} mt-1`} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="w-40 text-sm font-medium">
          Category
          <input className={`${inputCls} mt-1`} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="General" />
        </label>
        <label className="w-28 text-sm font-medium">
          Price ($)
          <input className={`${inputCls} mt-1`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" />
        </label>
        <button type="submit" className={btnPrimary} disabled={saving}>
          {editing ? "Save changes" : "Add product"}
        </button>
        {editing && (
          <button type="button" className={btnGhost} onClick={reset}>
            Cancel
          </button>
        )}
      </form>

      <div className={`${cardCls} overflow-x-auto`}>
        {!products ? (
          <p className="text-sm text-muted">Loading...</p>
        ) : products.length === 0 ? (
          <p className="text-sm text-muted">No products yet. Add your first one above.</p>
        ) : (
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="pb-2">Name</th>
                <th className="pb-2">Category</th>
                <th className="pb-2">Price</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className="border-t border-sage/40">
                  <td className={`py-2.5 font-medium ${p.active ? "" : "text-muted line-through"}`}>{p.name}</td>
                  <td className="py-2.5">{p.category}</td>
                  <td className="py-2.5">{usd(p.priceCents)}</td>
                  <td className="space-x-3 py-2.5 text-right text-xs font-semibold">
                    <button
                      className="text-brand-blue underline"
                      onClick={() => {
                        setEditing(p.id);
                        setName(p.name);
                        setCategory(p.category);
                        setPrice((p.priceCents / 100).toFixed(2));
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="text-brand-green underline"
                      disabled={saving}
                      onClick={() => store(p.id, { ...p, active: !p.active })}
                    >
                      {p.active ? "Hide" : "Show"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
