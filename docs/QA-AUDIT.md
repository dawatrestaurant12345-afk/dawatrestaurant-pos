# Dawat Restaurant POS — QA Audit

Status: **Audit complete — 23-Nov-2026**, incl. second-level peak-hour audit (§8). Final assessment at the end. Nothing deployed.

Test data decision (owner): tests ran on the shared production database with clearly tagged
QA data (QA accounts, tables 16.1–16.4, "QA-TEST" notes), all removed afterwards.

---

## 1. Architecture (discovered)

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router) + React 19, client components (`src/screens`, `src/components`), axios, react-hot-toast, recharts, lucide-react |
| Backend | Next.js Route Handlers (`src/app/api/**/route.ts`), server-only helpers in `src/server` |
| Database | Supabase Postgres. 16 SQL migrations (`supabase/migrations`), RLS enabled, business logic in SQL functions (place_order, edit_order, bill_order, merge_tables, claim_kot_jobs …) |
| Auth | Supabase Auth (email + password), session cookie via `@supabase/ssr`; staff profile + role in `staff` table; route guard in `src/proxy.ts`; role checks in every API route (`src/server/auth.ts`) |
| Realtime | Supabase Realtime Broadcast, private topics (`staff-<id>`, `public-<id>`) |
| Printing | (1) Bills: browser print window (`receipt.js`); (2) KOT: `print-agent/` Node program on manager PC → ESC/POS over TCP 9100, jobs in `kot_jobs`, print-key auth |
| Hosting | Vercel (`vercel.json`: functions in `icn1` Seoul), Supabase project `ap-northeast-2` Seoul |
| Tests (existing) | Vitest — 71 unit tests; `tests/db` has an in-memory Postgres (PGlite) harness for SQL functions |
| Payments | **No payment gateway.** Bills record the payment mode (cash / UPI / card) chosen by staff |

### Live system facts (read-only checks)
- Live site `https://dawatrestaurant-pos.vercel.app` responds (health 200, ~0.3–0.5 s).
- **Live and local use the SAME database** (identical menu IDs). Any write from local testing = a write to production.
- **Live is behind GitHub `main`:** KOT printing endpoints return 404 on live (`/api/print-agent/jobs`, `/api/kitchen-printer`). Discounts, merge tables, guest page, privacy page are live.
- Security headers present: HSTS (preload), X-Frame-Options SAMEORIGIN, X-Content-Type-Options nosniff, Referrer-Policy. **No Content-Security-Policy.**
- `npm audit` (production deps): 3 moderate — `uuid` via `exceljs` (Excel export). No high/critical.

### Production data snapshot (read-only)
restaurants 1 · staff 3 (admin 1, waiter 1, queue_manager 1 — **no manager, no kitchen account**) · tables 47 (all free) · categories 18 · dishes 273 · orders 11 (7 completed, 4 cancelled) · bills 7 (all cash) · cancellations 11 · waitlist 6 · KOT jobs 1 waiting · leftover unused tables: customers/loyalty (empty), `web_menu_items` 245 + `menu_categories` 18 (old backup).

Integrity checks run: orphan items/bills, order total = Σ items, bill maths (subtotal − discount + GST = total), bill items = subtotal, one bill per order, unique daily bill numbers, one open order per table, table ↔ order consistency, merged-table status. **Result: no issues found.**

---

## 2. Module inventory

### Pages (24 routes)
| Area | Pages | Roles |
|---|---|---|
| Public | `/login`, `/welcome` (guest QR page), `/menu` (digital menu), `/privacy` | everyone |
| Admin / Manager | `/admin/dashboard`, `/admin/tables`, `/admin/takeaway`, `/admin/menu`, `/admin/orders`, `/admin/billing`, `/admin/reports`*, `/admin/staff`*, `/admin/settings`* | admin, manager (*admin only) |
| Captain / Waiter | `/waiter/tables` (+ order screen), `/waiter/orders` | waiter, admin, manager |
| Kitchen | `/kitchen/orders`, `/kitchen/completed` | kitchen, admin, manager |
| Queue | `/queue` (waiting list) | queue_manager, admin, manager |

### Features present
Order taking (dine-in, takeaway/parcel) · add/edit items, notes · item & whole-order cancel with reason (admin/manager only) · merge tables (any section), order from any merged table, combine running orders · billing: GST (CGST/SGST split), discount % / ₹, dated discount offers, payment mode cash/UPI/card, change payment mode later, receipt print, bill history · KOT: auto KOT / additional / cancelled / reprint / test, print agent, KOT status & alert · kitchen display (status flow pending → preparing → ready → served) · waiting list / queue with table allocation · menu & category CRUD, veg/non-veg, availability · table CRUD, AC/Non-AC sections, 1.1-style numbers · staff CRUD with roles · settings (restaurant, GST, guest links, discount days, kitchen printer, password) · reports (daily, monthly, day-wise, Excel export) · dashboard · guest welcome page, digital menu, QR standee download.

### Features NOT present (will be marked N/A, not "failed")
Delivery orders · payment gateway / online payment · split bill / split payment / partial payment · change calculation · refunds · moving an order to another table · inventory / stock / purchases / suppliers · expenses · shifts / cash register · customer database / loyalty (removed on request) · item price override at order time.

### API endpoints (36 route files)
Every endpoint and its guard was listed from the code: public (`auth/login`, `auth/logout`, `health`, `restaurant/public`, `menu` GET, `categories` GET, `realtime/topics`), staff, staff-not-kitchen, manager, admin, queue access, and print-agent (print key). Full table in the working notes; each will be tested for unauthorised access in Phase 6.

---

## 3. Roles & permissions matrix (from code) — to be verified in Phase 6

| Action | admin | manager | waiter (captain) | kitchen | queue_manager | guest |
|---|---|---|---|---|---|---|
| Place / add to order | ✔ | ✔ | ✔ | ✘ | ✘ | ✘ |
| Cancel dish / order | ✔ | ✔ | ✘ | ✘ | ✘ | ✘ |
| Change order status | ✔ | ✔ | ✔ | ✔ | — | ✘ |
| Merge / separate tables | ✔ | ✔ | ✔ | ✘ | ✘ | ✘ |
| Billing, discounts | ✔ | ✔ | ✘ | ✘ | ✘ | ✘ |
| Menu / tables CRUD | ✔ | ✔ | ✘ | ✘ | ✘ | ✘ |
| Reports, Staff, Settings | ✔ | ✘ | ✘ | ✘ | ✘ | ✘ |
| Waiting list | ✔ | ✔ | — | ✘ | ✔ | ✘ |
| View menu / guest page | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

---

## 4. Testing strategy

| Phase | How | Writes data? |
|---|---|---|
| 2 UI/UX | Every page at 375 px (phone), 768 px (tablet), 1366 px (desktop): layout, overflow, horizontal scroll, console errors, broken images, every control | Read-only browsing; forms only in the test environment |
| 3 POS functional | Order lifecycle, dine-in, takeaway, merge, KOT, billing, discounts, cancel — with maths verified by script | **Test environment only** |
| 4 Other modules | CRUD for menu, categories, tables, staff, discount days, settings, waitlist; reports/dashboard numbers vs. raw data | **Test environment only** |
| 5 Data integrity | Read-only integrity script (done once on production ✔), repeated on the test DB after every scenario; concurrency: parallel orders on the same table, parallel billing, parallel KOT claims | Test environment |
| 6 Auth / permissions | Every API with no session, wrong role, other role; direct URL access; logout / expiry | Test environment (needs one account per role) |
| 7 Security | RLS review, injection/XSS inputs, IDOR on ids, rate limiting, secrets in client bundle, headers/CORS, dependency audit | Non-destructive; test environment |
| 8 Performance | Timed API calls and page loads (live, read-only GETs), bundle size, repeated requests, larger data sets in test DB | Live: read-only. Load tests: test env |
| 9 E2E scenarios | Scenarios 1, 2, 4, 5, 6 (3 = delivery → N/A) + merge-table and KOT-printer scenarios | Test environment |
| 10 Automation | Playwright E2E suite (desktop/tablet/mobile, screenshots on failure, console/network error capture) + extra Vitest integration tests on PGlite | Test environment |
| 11 Fixes | Each bug: ID, steps, expected/actual, severity, root cause, fix, retest, regression run | Code only; **no deploy** |
| 12 Report | Final production readiness report in this file | — |

**KOT printing:** tested with the fake ESC/POS network printer (`print-agent/fake-printer.mjs`).
A real thermal printer is not available → real-hardware printing will be marked **BLOCKED**.
**Bill printing:** browser print window — layout verified as HTML; physical print **BLOCKED**.

---

## 5. Testing log

| Date | Phase | Action | Result |
|---|---|---|---|
| 23-Nov | 1 | Code inventory: 24 pages, 36 API route files, 16 migrations, 21 tables, 33 SQL functions | done |
| 23-Nov | 1 | Live site health, headers, region; live vs local database | up, Seoul (icn1), **same database**, no CSP |
| 23-Nov | 1 | Live feature check | live is **behind GitHub main** (KOT printing 404) |
| 23-Nov | 1 | `npm audit` (production deps) | 3 moderate (uuid via exceljs) |
| 23-Nov | 1 | Production integrity, read-only | no issues |
| 23-Nov | 10 | Installed Playwright 1.55.1 + Chromium; 5 QA accounts (one per role) | done |
| 23-Nov | 6 | Permission matrix: 47 probes × 6 identities (282 checks) + print key, public data, login, logout | **pass** |
| 23-Nov | 3/9 | Workflow scenarios via API (dine-in, takeaway, cancel, validation, merge, concurrency, reprint) | 6/7 pass → **BUG-001 found** |
| 23-Nov | 11 | BUG-001 and BUG-002 fixed; full API regression | 22/22 pass |
| 23-Nov | 4 | Module CRUD: menu, categories, tables, staff, discount offers, settings, waiting list, reports | 7/7 pass |
| 23-Nov | 7 | Public-key database probe (20 tables, 27 functions), XSS sinks, bundle secrets, CORS, cookies, login rate limit | see §7.8 |
| 23-Nov | 2 | 19 pages × desktop/tablet/phone (57) + 7 wrong-role URL checks; screenshots reviewed | 64/64 pass |
| 23-Nov | 9 | Scenario 1 through the real screens (captain → kitchen → manager bill → receipt) on desktop + phone | 2/2 pass (after 1 test-selector fix) |
| 23-Nov | 8 | Live read-only timings (10 endpoints × 8) + 20 concurrent staff | see §7.9 |
| 23-Nov | 5 | Integrity re-check after all test activity (29 orders, 19 bills, 31 KOTs) | no issues |
| 23-Nov | — | QA data removed (18 orders, 12 bills, 30 KOTs, 1 waitlist) and QA accounts deleted; integrity re-check | clean, no issues |
| 23-Nov | 11 | Final regression: 71 unit tests, type check, lint | pass |

How to re-run: `node scripts/qa-accounts.mjs` → `npx playwright test` (dev server running) →
`node scripts/qa-cleanup.mjs --apply` → `node scripts/qa-accounts.mjs --delete`.
Read-only check any time: `node scripts/qa-integrity.mjs`.

---

## 6. Bugs

| ID | Severity | Module | Status |
|---|---|---|---|
| BUG-001 | **High** | Orders / permissions | **Fixed + retested** (not yet deployed) |
| BUG-002 | Low | Orders / permissions | **Fixed + retested** (not yet deployed) |

### BUG-001 — A captain could cancel a whole order through the status endpoint
- **Steps:** captain places an order → `PUT /api/orders/<id>/status` with `{ "status": "cancelled" }`.
- **Expected:** 403 — only admin / manager may cancel (owner's rule), with a reason and a CANCELLED KOT.
- **Actual:** 200 — the whole order was cancelled and the table freed: no reason recorded, no CANCELLED KOT, kitchen not told why.
- **Root cause:** the status route only blocked the kitchen role from "cancelled"; the cancel rule was enforced on `/api/orders/:id/cancel` but not here.
- **Fix:** `src/app/api/orders/[id]/status/route.ts` refuses "cancelled" for everyone and points to the cancel flow (no screen used this path).
- **Retest:** S4/S6 scenario now gets 403; new permission probe "status=cancelled denied for all roles"; full regression green.
- **Note:** the **live site still has this bug** until the current code is deployed.

### BUG-002 — Queue manager could change kitchen order statuses
- **Steps:** queue manager → `PUT /api/orders/<id>/status` `{ "status": "served" }`.
- **Expected:** 403 — the queue manager only handles the waiting list.
- **Actual:** allowed (any signed-in staff could).
- **Fix:** same route refuses the queue_manager role. **Retest:** permission matrix row updated, pass.

(Two test-script mistakes were also corrected during the run — a selector that matched "+ Add note"; they were not application bugs.)

---

## 7. Final production readiness report

### 7.1 Totals
| | |
|---|---|
| Modules discovered | **17** (login/auth, dashboard, tables & sections, merge tables, captain order screen, takeaway, orders, billing & discounts, KOT printing, kitchen display, waiting list, menu & categories, staff, reports, settings, guest welcome page + digital menu, privacy page) |
| Pages tested | **19** page routes × 3 screen sizes = 57 page checks, + 7 wrong-role URL checks |
| Automated test cases executed | **166**: Playwright 95 (5 sign-in, 10 permission suites = 282 checks, 7 workflows, 7 module CRUD, 64 page/access, 2 full UI flows) + 71 unit tests |
| Passed | **166** (after fixes) |
| Failed (first run) | 1 application bug (BUG-001) + 2 test-script mistakes; all resolved |
| Fixed bugs | 2 (BUG-001 High, BUG-002 Low) |
| Remaining bugs | **0 functional bugs**; open findings below |

### 7.2 Remaining findings (not bugs in the features, need a decision)
| ID | Severity | Finding | Recommendation |
|---|---|---|---|
| DEP-01 | **High** | Live site runs an **older version**: no KOT printing, no loaders, no custom cancel reason, and **BUG-001 still open on live** | Deploy the current `main` after you approve this report |
| OPS-01 | Medium | A KOT print key is set but **no printer IP** and the print program has never connected → every order queues a KOT and admins see the red "KOTs not printed" banner (order #1010 waiting) | Finish the printer setup (docs/KOT-PRINTER-SETUP.md) or remove the key until then |
| SEC-01 | Medium | No **Content-Security-Policy** header (other security headers present) | Add a CSP in `next.config.ts` (allow self, Supabase, Google Fonts) |
| DEP-02 | Medium | Database in **Seoul**; staff are in India (~100 ms extra per request) | Optional move to Mumbai before go-live (see earlier plan) |
| SEC-02 | Low | Login cookie has `SameSite=Lax` but not `Secure` / `HttpOnly` (Supabase default; HSTS preload limits the risk) | Set `secure: true` for cookies in production; HttpOnly would break live updates in the browser |
| SEC-03 | Low | `npm audit`: 3 moderate (uuid via exceljs, used only for Excel export in the browser) | Update exceljs when a fixed version is available |
| DB-01 | Low | Unused tables left in the database: customers/loyalty (empty), `web_menu_items` 245 + `menu_categories` 18 (old backup, **readable by anyone** — only menu data) | Drop them after a final backup |
| PERF-01 | Low | Order screen downloads the full menu (87 KB) every time it opens | Fine at this size; cache later if the menu grows |
| DATA-01 | Info | Test bills used **today's daily bill numbers 2–13** (cleaned up, numbers can't be reused) → **next real bill today is No. 14**; order numbers continue at 1030 | — |

### 7.3 Security (Critical: **none found**)
- **Access control:** every API route checks the role on the server; 282 permission checks pass. Direct URL access to other roles' pages redirects.
- **Database:** Row-Level Security blocks all tables for the public key (0 rows, writes refused); all business SQL functions are revoked from public/anon/authenticated (server key only).
- **Secrets:** no service key or session secret in the 12 live JavaScript files (891 KB scanned).
- **Injection / XSS:** all database access uses the Supabase query builder (parameterised); React escapes output; the only raw-HTML sinks (receipt / QR print windows) escape user text (`escapeHtml`) or use fixed values.
- **CSRF / CORS:** cross-site preflight gets no CORS permission; cookies SameSite=Lax; JSON-only APIs.
- **Login:** same message for wrong password and unknown email; rate limit 10 attempts / 15 min (verified: 11th → 429); deactivated accounts cannot sign in.
- **Print program:** separate print key (hash stored), staff logins and wrong keys refused (401).
- **Validation:** prices always taken from the menu (client price ignored — verified), quantities 1–99, unavailable dishes refused, discounts capped / >100 % refused, GST 0–28, GSTIN format, links must be https.

### 7.4 Database integrity
3 full read-only checks (before, after all tests, after cleanup): orphans, totals = Σ items, bill maths (subtotal − discount + GST = total), % discounts, bill items = subtotal, one bill per order, completed ⇔ billed, unique daily bill numbers, one open order per table, table ↔ order links, merged-table states. **0 issues.** Concurrency: two staff ordering the same table at once → one order with both dishes; two cashiers billing at once → exactly one bill (the other gets 409).

### 7.5 UI / UX
57 page checks: no console errors, no failed requests, no broken images, no sideways scrolling at 375 px, 768 px, 1366 px; loaders shown instead of empty-state flashes; phone screenshots reviewed by hand (tables, billing, kitchen) — no overlaps.

### 7.6 Browser compatibility
**Tested:** Chromium (Chrome / Edge engine) desktop, tablet size and Android phone (Pixel 7 profile). **Not tested (BLOCKED – not installed):** Safari / iOS, Firefox.

### 7.7 KOT printing
KOT creation verified in this audit (new, additional = only new dishes, cancelled, reprint, merged-table "for T…" tags, parcel). End-to-end printing through the print program and a fake ESC/POS network printer was verified on 21-Nov (incl. printer off → waits → prints when back, no duplicates). **Real thermal printer: BLOCKED** (no hardware). **Live site: not deployed** (DEP-01).

### 7.8 Billing & payments
Verified to the rupee: GST on (subtotal − discount), % and ₹ discounts, cap at subtotal, cash / card / UPI recorded, payment mode change after billing, duplicate billing refused, cancelled order can't be billed, table freed after bill, merged tables listed on the bill, receipt window opens with the right total. **N/A (not in the product):** payment gateway, split / partial payment, change calculation, refunds. Physical receipt printing: **BLOCKED** (browser print dialog).

### 7.9 Performance (live, from India, read-only)
Pages 0.2–0.3 s median; staff APIs 0.33–0.58 s median (p90 ≤ 0.68 s); menu payload 87 KB; 20 simultaneous staff requests all succeeded (median 1.1 s). No slow queries observed at current data size.

### 7.10 Deployment configuration
Vercel functions in Seoul next to Supabase ✔; HSTS, X-Frame-Options, nosniff, Referrer-Policy ✔; CSP ✘ (SEC-01); live behind `main` (DEP-01); `NEXT_PUBLIC_APP_URL` must be set to the live link before printing table QR codes.

### 7.11 Not applicable (features not in the product)
Delivery orders · payment gateway · split/partial payment · refunds · moving an order to another table · inventory / stock / purchases / suppliers · expenses · shifts / cash register · customer database / loyalty (removed on request).

---

## 8. Second-level audit — peak-hour rush (23-Nov-2026)

Tools: `scripts/qa-peak.mjs` (rush simulator with its own expected ledger, timing every request)
and `scripts/qa-kot-chaos.mjs` (rush + real print program + fake ESC/POS printer, with the printer
and the print program killed mid-rush). All test data tagged and removed; printer settings,
print key and existing KOTs saved and restored.

### 8.1 Load on the LIVE site (Vercel + Supabase, real infrastructure)
11 staff at once (6 captains, 2 cashiers, kitchen, admin dashboard, queue manager), all tables
turning over, parcels, add-on rounds, kitchen status changes, dish / order cancellations,
discounts, two cashiers billing in parallel.

| Measure | Result |
|---|---|
| Orders | 103 (83 table seatings, 20 parcels) · 100 billed · 2 cancelled |
| Load | 1,210 requests in 153 s = **475 req/min** (≈ 5–10× a real peak hour) |
| Server errors (5xx) / network errors | **0 / 0** |
| All requests | p50 **0.59 s** · p95 **1.3 s** · max 3.9 s (11 simultaneous logins) |
| Send to Kitchen (POST /api/orders) | p50 1.15 s · p95 1.57 s · max 2.1 s |
| Add items (PUT /api/orders/:id) | p50 0.98 s · p95 1.57 s |
| Generate Bill (POST /api/bills) | p50 0.82 s · p95 1.31 s |
| Kitchen status change | p50 0.57 s · p95 0.91 s |
| Screens: tables / orders / menu / waitlist / bills | p50 0.47–0.58 s · p95 < 1 s |
| Dashboard | p50 0.40 s · p95 0.83 s |

**No lag under 5–10× peak load.** Slowest everyday action: Send to Kitchen ≈ 1.1 s (India → Seoul
distance is part of it — see DEP-02).

### 8.2 Correctness under load (verified against the database after the rush)
- Lost orders: **0** · unexpected extra orders: **0** · tables with two open orders: **0**
- Every one of 100 bills correct to the rupee (subtotal, % / ₹ discount, GST, total)
- Daily sales report = Σ today's bills, and cash / UPI / card split = bills — **exact**
- Duplicate daily bill numbers: **0**
- Integrity script: 114 orders, 443 dish lines, 107 bills — **0 issues**
- Inventory deductions: **N/A** (no inventory module)

### 8.3 Accidents and failures
| Scenario | Before fix | After fix |
|---|---|---|
| Two captains add to the same table at the same moment | both kept ✅ | ✅ |
| Two captains start the same free table (stale screens) | one order ✅ | ✅ |
| Wrong payment mode, then two cashiers bill at once | one bill ✅ | ✅ |
| Last dish cancelled on a parcel | whole order cancelled, can't be billed ✅ | ✅ |
| **Double tap "Send to Kitchen"** | ❌ dishes doubled | ✅ no duplicate |
| **Signal lost after Send, captain sends again** | ❌ dishes doubled | ✅ no duplicate |
| Kitchen printer off 25 s mid-rush | 77/77 printed once ✅ | 71/71 ✅ |
| **Manager PC (print program) killed 20 s mid-rush** | ⚠ 2 orders' KOTs out of sequence, wait up to 160 s | ✅ in sequence, max 89 s |

KOT wait during the chaos runs (median ~70 s) reflects a deliberate overload: 71 KOTs in under
2 minutes (~40× a real kitchen) plus 45 s of outages; the print program handles ≈ 1 KOT/s, a busy
real hour produces a few per minute, normal order-to-paper time 2–4 s (21-Nov test).
Local build speed numbers (p50 0.78 s, p95 2.8 s) are not representative: this PC is in India,
far from the Seoul database; the live numbers in 8.1 are the real ones.

### 8.4 Bugs found and fixed
| ID | Severity | Problem | Fix | Status |
|---|---|---|---|---|
| PEAK-01 | **High** | Double tap on "Send to Kitchen" added the dishes twice (double food, double charge) | Each send carries a request key; `place_order_once` (advisory lock + `order_request_keys`) counts it once; button guarded against a second tap | Fixed, retested ✅ |
| PEAK-02 | **High** | Signal lost after Send → captain resends → dishes added twice | Same request key; on no-connection the screen reloads the table's order so a resend only adds what is missing; clear message to the captain | Fixed, retested ✅ |
| PEAK-03 | Medium | Print program closed mid-print: its KOTs stuck 2 min, newer KOTs printed first (CANCELLED before the dish) | `claim_kot_jobs`: KOTs of one order strictly in sequence; stuck KOT released after 30 s | Fixed, retested ✅ |
| SEC-04 | Medium | `npm audit`: 7 moderate Next.js advisories (cache / image / edge features, mostly not used here); the build prints a security upgrade notice | Upgrade Next.js to the patched 16.x release | Open |

Migration `20261123000017_order_request_keys.sql` — **run in Supabase ✔**. Code fixes are in
`main` locally, **not deployed**.

### 8.5 Side effects of testing (real data)
- Today's daily bill counter is at **210** → the next real bill today is **No. 211** (test bills
  were deleted; numbers cannot be reused).
- A real order **#1187** (Admin, table 1.1, 12:56 pm) was placed during the test and left untouched.

## Assessment (after the second-level audit): **READY AFTER MINOR FIXES**

**Peak hours:** the live system handled 5–10× a real peak (103 orders, 11 staff, 475 requests/min)
with no errors, no lost or duplicated orders, exact bills and exact sales reports; the slowest
everyday action (Send to Kitchen) took about 1.1 s. The two High problems that only appear in a
rush (double tap / lost signal doubling dishes) and the KOT-order problem are fixed and retested.

**Still required before go-live:** (1) deploy current `main` — the live site still has BUG-001,
PEAK-01/02/03 and no KOT printing; (2) finish or pause the KOT printer setup; (3) add a CSP and
upgrade Next.js (SEC-01, SEC-04); then (4) re-run the QA suite and a short rush on the live build.

---

### First-level assessment (for reference)
**Why not "ready":** the live site runs older code with BUG-001 (a captain can cancel a whole
order) and without KOT printing; the half-finished printer setup makes admins see a permanent
"KOTs not printed" banner; and there is no Content-Security-Policy.

**Why not "not ready":** every core workflow — ordering, adding items, KOT creation, kitchen
flow, cancellations, merge tables, billing with discounts and GST, takeaway — passed on desktop,
tablet and phone; permissions hold for all five roles; the data stayed consistent under
concurrent use; and no critical security issue was found.

**To be production-ready:** (1) approve and deploy current `main`; (2) finish or pause the KOT
printer setup; (3) add a CSP (+ `Secure` cookies) — then re-run the QA suite on the live build.
