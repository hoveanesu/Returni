import { card } from "@/lib/ui";

export default function EngagementPage() {
  return (
    <section className={`${card} space-y-2`}>
      <h1 className="text-xl font-bold">Engagement</h1>
      <p className="text-sm text-muted">
        Promotions from your favourite businesses and your activity arrive in the next update.
      </p>
    </section>
  );
}
