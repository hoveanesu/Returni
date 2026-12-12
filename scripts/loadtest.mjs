// Simple load test for the PUBLIC pages of a deployed RETURNi site.
// Usage: node scripts/loadtest.mjs https://your-address
// It raises the number of simultaneous visitors step by step and prints speed and errors.
// Run it against your own site only, and not on a business day: it creates real traffic.
const base = (process.argv[2] || "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.log("Usage: node scripts/loadtest.mjs https://your-address");
  process.exit(1);
}
const paths = ["/", "/merchants", "/customers", "/how-it-works", "/install"];
const steps = [5, 10, 25, 50];
const secondsPerStep = 15;

const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] ?? 0;

for (const users of steps) {
  const times = [];
  let errors = 0;
  const stopAt = Date.now() + secondsPerStep * 1000;
  async function worker(id) {
    let i = id;
    while (Date.now() < stopAt) {
      const t0 = performance.now();
      try {
        const res = await fetch(base + paths[i++ % paths.length], {
          headers: { "user-agent": "returni-loadtest" },
        });
        await res.arrayBuffer();
        if (res.status >= 400) errors++;
      } catch {
        errors++;
      }
      times.push(performance.now() - t0);
    }
  }
  await Promise.all(Array.from({ length: users }, (_, i) => worker(i)));
  times.sort((a, b) => a - b);
  console.log(
    `${String(users).padStart(3)} visitors | ${(times.length / secondsPerStep).toFixed(1)} requests/s | ` +
      `median ${pct(times, 50).toFixed(0)} ms | slowest 5% over ${pct(times, 95).toFixed(0)} ms | ` +
      `errors ${errors}/${times.length}`
  );
}
