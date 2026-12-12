// RETURNi load test for Grafana k6.  READ-ONLY: it never records sales,
// redeems BackPay, taps invites or touches Gold Drop draws.
// How to run: see loadtest/README.md
import http from "k6/http";
import { check, sleep } from "k6";
import { Trend, Counter, Rate } from "k6/metrics";

// ---------- settings (all from environment variables, nothing stored here) ----------
const BASE_URL = (__ENV.BASE_URL || "").replace(/\/$/, "");
const SUPABASE_URL = (__ENV.SUPABASE_URL || "").replace(/\/$/, "");
const ANON_KEY = __ENV.SUPABASE_ANON_KEY || ""; // the public anon key, never the service-role key
const CUSTOMER_EMAILS = (__ENV.CUSTOMER_EMAILS || "").split(",").map((s) => s.trim()).filter(Boolean);
const CUSTOMER_PASSWORD = __ENV.CUSTOMER_PASSWORD || "";
const MERCHANT_EMAIL = __ENV.MERCHANT_EMAIL || "";
const MERCHANT_PASSWORD = __ENV.MERCHANT_PASSWORD || "";
const SEARCH_PHONE = __ENV.SEARCH_PHONE || ""; // a customer phone that has bought from the test merchant
const STAGE = __ENV.STAGE || "100"; // 100 | 500 | 1000 | 5000 | 10000 | 20000 | ramp
const HOLD = parseInt(__ENV.HOLD || "60", 10); // seconds to hold the peak
const CONFIRM_BIG = __ENV.CONFIRM_BIG === "yes";

const STAGES = { "100": 100, "500": 500, "1000": 1000, "5000": 5000, "10000": 10000, "20000": 20000 };
const RAMP_STEPS = [100, 500, 1000, 5000, 10000, 20000];

if (!BASE_URL) throw new Error("Set BASE_URL, for example https://your-app.vercel.app");
const peak = STAGE === "ramp" ? 20000 : STAGES[STAGE];
if (!peak) throw new Error("STAGE must be 100, 500, 1000, 5000, 10000, 20000 or ramp");
if (peak >= 5000 && !CONFIRM_BIG) {
  throw new Error(
    "Stages of 5,000 or more can hit Vercel and Supabase limits and slow the live app. " +
      "Read README.md, then add  $env:CONFIRM_BIG='yes'  to continue."
  );
}

// ---------- what we measure ----------
const names = [
  "page_home", "page_merchants", "page_customers", "page_how", "page_install", "page_login",
  "cust_overview", "cust_purchases", "cust_backpay", "cust_golddrop", "cust_prices",
  "cust_leaderboard", "cust_engagement", "mer_data", "mer_offers", "mer_search",
];
const trends = {};
names.forEach((n) => (trends[n] = new Trend("t_" + n, true)));
const bad = new Rate("app_errors"); // wrong status or an error body
const throttled = new Counter("responses_429");
const timeouts = new Counter("timeouts_or_network_errors");
const serverErrors = new Counter("responses_5xx");

// ---------- load shape ----------
function stagesFor(share) {
  const steps = STAGE === "ramp" ? RAMP_STEPS : [peak];
  const out = [];
  let prev = 0;
  steps.forEach((s) => {
    const target = Math.max(1, Math.round(s * share));
    // longer ramps for bigger steps so the platforms get time to scale
    const ramp = Math.max(30, Math.min(300, Math.round(s / 40)));
    out.push({ duration: ramp + "s", target: target });
    out.push({ duration: HOLD + "s", target: target });
    prev = target;
  });
  out.push({ duration: "30s", target: 0 });
  return out;
}

const scenarios = {
  visitors: { executor: "ramping-vus", exec: "visitor", startVUs: 0, stages: stagesFor(0.3), gracefulRampDown: "20s" },
};
if (CUSTOMER_EMAILS.length && CUSTOMER_PASSWORD) {
  scenarios.customers = { executor: "ramping-vus", exec: "customer", startVUs: 0, stages: stagesFor(0.6), gracefulRampDown: "20s" };
}
if (MERCHANT_EMAIL && MERCHANT_PASSWORD) {
  scenarios.merchants = { executor: "ramping-vus", exec: "merchant", startVUs: 0, stages: stagesFor(0.1), gracefulRampDown: "20s" };
}

export const options = {
  scenarios: scenarios,
  discardResponseBodies: false,
  thresholds: {
    // safety stop: abort the whole test if more than 10% of requests fail
    http_req_failed: [{ threshold: "rate<0.10", abortOnFail: true, delayAbortEval: "45s" }],
    app_errors: ["rate<0.02"],
    http_req_duration: ["p(95)<2000"],
  },
};

// ---------- helpers ----------
function login(email, password) {
  const r = http.post(
    SUPABASE_URL + "/auth/v1/token?grant_type=password",
    JSON.stringify({ email: email, password: password }),
    { headers: { apikey: ANON_KEY, "Content-Type": "application/json" } }
  );
  if (r.status !== 200) throw new Error("Login failed for " + email + " (status " + r.status + ")");
  return r.json("access_token");
}

function record(name, res) {
  trends[name].add(res.timings.duration);
  if (res.status === 0) timeouts.add(1);
  if (res.status === 429) throttled.add(1);
  if (res.status >= 500) serverErrors.add(1);
  const ok = res.status >= 200 && res.status < 300;
  bad.add(!ok);
  return ok;
}

function rpc(name, metric, fn, token, body) {
  const res = http.post(SUPABASE_URL + "/rest/v1/rpc/" + fn, JSON.stringify(body || {}), {
    headers: { apikey: ANON_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    tags: { name: metric },
    timeout: "30s",
  });
  record(metric, res);
  return res;
}

function think() {
  sleep(1 + Math.random() * 3); // people read the screen between taps
}

// ---------- one-time setup: sign in once, reuse the tokens ----------
export function setup() {
  const data = { customerTokens: [], merchantToken: "", merchantId: "" };
  if (scenarios.customers || scenarios.merchants) {
    if (!SUPABASE_URL || !ANON_KEY) throw new Error("Set SUPABASE_URL and SUPABASE_ANON_KEY");
  }
  if (scenarios.customers) {
    CUSTOMER_EMAILS.forEach((e) => data.customerTokens.push(login(e, CUSTOMER_PASSWORD)));
  }
  if (scenarios.merchants) {
    data.merchantToken = login(MERCHANT_EMAIL, MERCHANT_PASSWORD);
    const m = http.get(SUPABASE_URL + "/rest/v1/merchants?select=id&limit=1", {
      headers: { apikey: ANON_KEY, Authorization: "Bearer " + data.merchantToken },
    });
    const rows = m.status === 200 ? m.json() : [];
    if (!rows.length) throw new Error("The merchant test account has no business linked.");
    data.merchantId = rows[0].id;
  }
  return data;
}

// ---------- what each kind of user does ----------
const PAGES = [
  ["page_home", "/"], ["page_merchants", "/merchants"], ["page_customers", "/customers"],
  ["page_how", "/how-it-works"], ["page_install", "/install"], ["page_login", "/merchant/login"],
];

export function visitor() {
  const p = PAGES[Math.floor(Math.random() * PAGES.length)];
  const res = http.get(BASE_URL + p[1], { tags: { name: p[0] }, timeout: "30s" });
  record(p[0], res);
  check(res, { "page 200": (r) => r.status === 200 });
  think();
}

export function customer(data) {
  const token = data.customerTokens[__VU % data.customerTokens.length];
  // opening the app
  rpc("customer_overview", "cust_overview", "customer_overview", token);
  think();
  // then one or two other tabs, like a real visit
  const tabs = [
    ["cust_backpay", "customer_backpay", {}],
    ["cust_purchases", "customer_purchases", { p_limit: 50 }], // paginated purchases
    ["cust_golddrop", "customer_golddrop", {}],
    ["cust_prices", "customer_prices", {}],
    ["cust_leaderboard", "customer_leaderboard", {}],
    ["cust_engagement", "customer_engagement", {}], // offers, promotions, notifications
  ];
  for (let i = 0; i < 2; i++) {
    const t = tabs[Math.floor(Math.random() * tabs.length)];
    rpc(t[1], t[0], t[1], token, t[2]);
    think();
  }
}

export function merchant(data) {
  const token = data.merchantToken;
  const id = data.merchantId;
  rpc("merchant_data", "mer_data", "merchant_data", token, { p_merchant_id: id }); // the heaviest call
  think();
  rpc("merchant_offers", "mer_offers", "merchant_offers", token, { p_merchant_id: id });
  if (SEARCH_PHONE) {
    rpc("lookup_customer", "mer_search", "lookup_customer", token, { p_merchant_id: id, p_phone: SEARCH_PHONE });
  }
  think();
}

// ---------- report ----------
function num(v, d) {
  return typeof v === "number" ? v.toFixed(d === undefined ? 0 : d) : "-";
}

export function handleSummary(data) {
  const m = data.metrics;
  const val = (k, f) => (m[k] && m[k].values && m[k].values[f] !== undefined ? m[k].values[f] : undefined);
  const lines = [];
  lines.push("# RETURNi load test report");
  lines.push("");
  lines.push("- Stage: **" + STAGE + "** (peak " + peak + " virtual users), hold " + HOLD + " s");
  lines.push("- Target: " + BASE_URL);
  lines.push("- Customer test accounts: " + CUSTOMER_EMAILS.length + ", merchant test account: " + (MERCHANT_EMAIL ? "yes" : "no"));
  lines.push("- Peak virtual users reached: " + num(val("vus_max", "max")));
  lines.push("- Test duration: " + num((data.state && data.state.testRunDurationMs) / 1000) + " s");
  lines.push("");
  lines.push("## Overall");
  lines.push("");
  lines.push("| Measure | Value |");
  lines.push("|---|---|");
  lines.push("| Requests | " + num(val("http_reqs", "count")) + " |");
  lines.push("| Throughput (requests/s) | " + num(val("http_reqs", "rate"), 1) + " |");
  lines.push("| Failed requests (k6) | " + num(val("http_req_failed", "rate") * 100, 2) + " % |");
  lines.push("| App errors (non-2xx) | " + num(val("app_errors", "rate") * 100, 2) + " % |");
  lines.push("| Timeouts / network errors | " + num(val("timeouts_or_network_errors", "count")) + " |");
  lines.push("| 429 rate-limited responses | " + num(val("responses_429", "count")) + " |");
  lines.push("| 5xx server errors | " + num(val("responses_5xx", "count")) + " |");
  lines.push("| Response time median | " + num(val("http_req_duration", "med")) + " ms |");
  lines.push("| Response time p95 | " + num(val("http_req_duration", "p(95)")) + " ms |");
  lines.push("| Response time p99 | " + num(val("http_req_duration", "p(99)")) + " ms |");
  lines.push("");
  lines.push("## Per endpoint");
  lines.push("");
  lines.push("| Endpoint | Calls | Median ms | p95 ms | Max ms |");
  lines.push("|---|---|---|---|---|");
  const slow = [];
  names.forEach((n) => {
    const k = "t_" + n;
    const c = val(k, "count");
    if (!c) return;
    const p95 = val(k, "p(95)");
    lines.push("| " + n + " | " + c + " | " + num(val(k, "med")) + " | " + num(p95) + " | " + num(val(k, "max")) + " |");
    slow.push([n, p95]);
  });
  slow.sort((a, b) => b[1] - a[1]);
  lines.push("");
  lines.push("## Where it struggled (read this with the numbers above)");
  lines.push("");
  lines.push("- Slowest endpoints at the 95th percentile: " + slow.slice(0, 3).map((s) => s[0] + " (" + num(s[1]) + " ms)").join(", "));
  if (val("responses_429", "count") > 0) lines.push("- 429 responses: a rate limit was hit (Supabase, Vercel or the RETURNi limiter). Check which in their dashboards.");
  if (val("responses_5xx", "count") > 0) lines.push("- 5xx responses: server or database errors. Check Supabase logs (API and Postgres) and Vercel function logs for the same minutes.");
  if (val("timeouts_or_network_errors", "count") > 0) lines.push("- Timeouts: usually database connections exhausted or a function limit. Check Supabase Reports > Database connections.");
  if (slow.length && slow[0][0] === "mer_data") lines.push("- mer_data is the heaviest call (the merchant's full history). Paging or server-side totals is the known fix.");
  lines.push("");
  lines.push("## Honest reading");
  lines.push("");
  lines.push("This report only describes the stage that was run, with the test accounts used. It does not by itself show 20,000-user readiness. The same account is reused by many virtual users, so database caching makes read results look better than 20,000 different people would. A laptop also cannot generate 10,000+ real concurrent users.");
  return {
    "load-test-report.md": lines.join("\n"),
    "load-test-summary.json": JSON.stringify(data, null, 2),
    stdout: lines.join("\n") + "\n",
  };
}
