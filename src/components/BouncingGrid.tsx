// RETURNi loading animation: a 3 x 3 grid of squares that bounce in sequence.
// Respects the reduced-motion setting (squares stay still and softly pulse off).
export default function BouncingGrid({
  size = 14,
  label = "Loading",
}: {
  size?: number;
  label?: string;
}) {
  const delays = [0, 1, 2, 1, 2, 3, 2, 3, 4]; // a diagonal wave
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-3">
      <style>{`
        @keyframes rtn-bounce {
          0%, 60%, 100% { transform: translateY(0); opacity: 0.55; }
          30% { transform: translateY(-${Math.round(size * 0.9)}px); opacity: 1; }
        }
        .rtn-sq { animation: rtn-bounce 1.1s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .rtn-sq { animation: none; opacity: 0.8; }
        }
      `}</style>
      <div
        aria-hidden="true"
        className="grid"
        style={{ gridTemplateColumns: `repeat(3, ${size}px)`, gap: Math.round(size * 0.35) }}
      >
        {delays.map((d, i) => (
          <span
            key={i}
            className="rtn-sq block rounded-[3px]"
            style={{
              width: size,
              height: size,
              animationDelay: `${d * 0.09}s`,
              background: i % 2 === 0 ? "var(--color-brand-green)" : "var(--color-brand-navy)",
            }}
          />
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
