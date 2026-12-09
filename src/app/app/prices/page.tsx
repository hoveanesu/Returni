import { card } from "@/lib/ui";

export default function PricesPage() {
  return (
    <section className={`${card} space-y-2`}>
      <h1 className="text-xl font-bold">RETURNi Prices</h1>
      <p className="text-sm text-muted">
        Offers you unlock with your BackPay arrive in the next update.
      </p>
    </section>
  );
}
