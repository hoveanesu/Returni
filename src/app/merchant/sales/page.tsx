"use client";

import { useMemo, useState, type FormEvent } from "react";

export default function RecordSalePage() {
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [product, setProduct] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [showReview, setShowReview] = useState(false);

  const total = useMemo(() => {
    return Math.max(0, Number(quantity) || 0) *
      Math.max(0, Number(unitPrice) || 0);
  }, [quantity, unitPrice]);

  const backPay = total * 0.03;

  function handleReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowReview(true);
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-gray-900 outline-none focus:border-green-700 focus:ring-1 focus:ring-green-700";

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8">
          <p className="text-sm font-semibold text-green-700">
            RETURNi MERCHANT PORTAL
          </p>
          <h1 className="mt-2 text-3xl font-bold text-gray-950">
            Record a Sale
          </h1>
          <p className="mt-2 text-gray-500">
            Record a customer purchase and preview their rewards.
          </p>
        </div>

        <form onSubmit={handleReview} className="space-y-6">
          <section className="rounded-2xl border border-gray-200 bg-white p-6">
            <h2 className="text-lg font-bold text-gray-900">
              Customer details
            </h2>

            <label className="mt-5 block text-sm font-medium text-gray-700">
              Customer phone number *
              <input
                className={inputClass}
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+263 7..."
                required
              />
            </label>

            <label className="mt-4 block text-sm font-medium text-gray-700">
              Customer name (optional)
              <input
                className={inputClass}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Enter customer name"
              />
            </label>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-6">
            <h2 className="text-lg font-bold text-gray-900">
              Purchase details
            </h2>

            <label className="mt-5 block text-sm font-medium text-gray-700">
              Product or service *
              <input
                className={inputClass}
                value={product}
                onChange={(e) => setProduct(e.target.value)}
                placeholder="What did the customer purchase?"
                required
              />
            </label>

            <div className="mt-4 grid grid-cols-2 gap-4">
              <label className="text-sm font-medium text-gray-700">
                Quantity *
                <input
                  className={inputClass}
                  type="number"
                  min="1"
                  step="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </label>

              <label className="text-sm font-medium text-gray-700">
                Unit price (USD) *
                <input
                  className={inputClass}
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </label>
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-6">
            <h2 className="text-lg font-bold text-gray-900">
              Sale summary
            </h2>

            <div className="mt-5 flex justify-between text-gray-600">
              <span>Purchase total</span>
              <span className="font-semibold text-gray-950">
                ${total.toFixed(2)}
              </span>
            </div>

            <div className="mt-4 flex justify-between text-gray-600">
              <span>Customer BackPay (3%)</span>
              <span className="font-semibold text-green-700">
                ${backPay.toFixed(2)}
              </span>
            </div>

            <div className="mt-4 flex justify-between text-gray-600">
              <span>Gold Drop</span>
              <span className="font-semibold text-gray-950">
                Eligibility to be checked
              </span>
            </div>

            <div className="mt-5 border-t border-gray-200 pt-5">
              <div className="flex justify-between text-lg font-bold">
                <span>Total sale</span>
                <span>${total.toFixed(2)}</span>
              </div>
            </div>
          </section>

          {showReview && (
            <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900">
              Sale details are ready for review. No transaction has been saved yet.
            </div>
          )}

          <button
            type="submit"
            className="w-full rounded-xl bg-green-700 px-6 py-4 font-semibold text-white hover:bg-green-800"
          >
            Review Sale
          </button>
        </form>
      </div>
    </main>
  );
}