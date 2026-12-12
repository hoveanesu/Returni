# RETURNi load test (k6)

Read-only. It opens public pages, customer screens and merchant screens. It never records a sale, redeems BackPay,
taps an invite or touches a Gold Drop draw. It uses only the public anon key. Never put the service-role key anywhere here.

## What it tests
| Who | Calls (all reads) |
|---|---|
| Visitors (30% of users) | `/`, `/merchants`, `/customers`, `/how-it-works`, `/install`, `/merchant/login` |
| Customers (60%) | `customer_overview`, then 2 of: `customer_backpay`, `customer_purchases` (50 rows, paging), `customer_golddrop`, `customer_prices`, `customer_leaderboard`, `customer_engagement` (offers, promotions, notifications) |
| Merchants (10%) | `merchant_data` (the heaviest), `merchant_offers`, and `lookup_customer` (search) if `SEARCH_PHONE` is set |

Note: `customer_engagement` creates a customer's invite code the first time it is opened. Open the Engagement tab once with each test customer before testing.

## One-time set up
1. Install k6: `winget install k6`, then close and reopen PowerShell and run `k6 version`.
2. Use TEST accounts only, never real customers.
   - A test merchant account (sign up normally, approve it, record a few sales for test phone numbers).
   - 3 to 10 test customer accounts that bought from that merchant. Customer accounts have no password, so set one in the Supabase SQL Editor for each TEST customer only:
     `update auth.users set encrypted_password = crypt('A-test-password-123', gen_salt('bf')), email_confirmed_at = coalesce(email_confirmed_at, now()) where email = 'c-xxxx@your-customer-domain';`
   - More test accounts make the result more honest. One account reused by thousands of users makes the database look faster than it is.
3. Prefer a staging copy: a second Supabase project and a second Vercel deploy. If you only have production, run the small stages (100, 500) outside business hours and tell active merchants.

## Run (Windows PowerShell, from the loadtest folder)
```
cd C:\Users\HP\Documents\CURSOR\Returni-project\loadtest
$env:BASE_URL = "https://your-app.vercel.app"
$env:SUPABASE_URL = "https://YOURREF.supabase.co"
$env:SUPABASE_ANON_KEY = "paste the anon public key"
$env:CUSTOMER_EMAILS = "c-one@domain,c-two@domain,c-three@domain"
$env:CUSTOMER_PASSWORD = "A-test-password-123"
$env:MERCHANT_EMAIL = "test-merchant@example.com"
$env:MERCHANT_PASSWORD = "the test merchant password"
$env:SEARCH_PHONE = "263770000001"
$env:STAGE = "100"
k6 run returni-load-test.js
```
Those `$env:` values only live in that PowerShell window. Do not paste them into a chat or commit them.

Do the stages in order and fix what breaks before moving up:
`$env:STAGE = "100"`, then `"500"`, then `"1000"`. After each run read `load-test-report.md` (written next to the script).

Stages of 5,000 and above need `$env:CONFIRM_BIG = "yes"` and should only be run against staging and with the Vercel and Supabase plan limits checked first. The test stops itself if more than 10% of requests fail.
`$env:STAGE = "ramp"` runs 100, 500, 1,000, 5,000, 10,000 and 20,000 in one go (long).
`$env:HOLD = "120"` changes how many seconds each peak is held (default 60).

## 10,000 and 20,000 users
A laptop and home internet cannot create that much real traffic, and the numbers would only show your own connection. Use Grafana Cloud k6 (`k6 cloud login`, then `k6 cloud run -e STAGE=10000 -e CONFIRM_BIG=yes ... returni-load-test.js`, passing each variable above with `-e`) after checking its current free limits.

## Reading the report
- Failed requests and app errors: aim for close to 0%.
- p95 response time: aim for under about 1 to 2 seconds for screens.
- 429 means a rate limit was hit, 5xx means server or database trouble, timeouts often mean the database ran out of connections.
- Look at Supabase (Reports: database connections, CPU, API) and Vercel (function logs, usage) for the same minutes as the test.
- 20,000 registered users and 20,000 users at the same moment are different things. Only the report for the stage actually run counts as evidence.

Add `load-test-report.md` and `load-test-summary.json` to `.gitignore` if you do not want them committed.
