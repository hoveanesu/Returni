// Branded loading screen: the RETURNi logo, name and brand message.
export default function Splash() {
  return (
    <div
      role="status"
      aria-label="Loading RETURNi"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white px-6 text-center"
    >
      <style>{`
        @keyframes returni-pop {
          0% { opacity: 0; transform: scale(0.85); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes returni-rise {
          0% { opacity: 0; transform: translateY(10px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes returni-bar {
          0% { transform: translateX(-120%); }
          100% { transform: translateX(320%); }
        }
      `}</style>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/returni-logo.png"
        alt=""
        width={120}
        height={120}
        style={{ animation: "returni-pop 0.6s ease-out both" }}
      />
      <p
        className="mt-5 text-3xl font-extrabold tracking-wide text-brand-navy"
        style={{ animation: "returni-rise 0.6s 0.15s ease-out both" }}
      >
        RETURNi
      </p>
      <p
        className="mt-2 text-sm font-semibold text-brand-green"
        style={{ animation: "returni-rise 0.6s 0.3s ease-out both" }}
      >
        Every Purchase Deserves More.
      </p>
      <div className="mt-8 h-1 w-28 overflow-hidden rounded-full bg-sage/40" aria-hidden="true">
        <div
          className="h-full w-1/3 rounded-full bg-brand-green"
          style={{ animation: "returni-bar 1.2s ease-in-out infinite" }}
        />
      </div>
    </div>
  );
}
