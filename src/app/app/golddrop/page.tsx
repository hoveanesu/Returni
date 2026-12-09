import { card } from "@/lib/ui";

export default function GoldDropPage() {
  return (
    <section className={`${card} space-y-2`}>
      <h1 className="text-xl font-bold">Gold Drop</h1>
      <p className="text-sm text-muted">
        Your weekly draw entries, next draw date and invites arrive in the next update.
      </p>
    </section>
  );
}
