// Quiet placeholder block for small loading areas.
export default function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={"animate-pulse rounded-xl bg-surface-alt motion-reduce:animate-none " + className}
    />
  );
}
