# 6 · The platform console

**Time:** 5 minutes · **Cost:** free · **You need:** steps 1–4 done, and a way
to run one line of SQL

There are two doors into this system, and one address can be behind both:

| | A **shop owner** | A **platform admin** |
|---|---|---|
| Signs in at | `/login/` | `/admin/` |
| Sees | One shop: its products, sales, customers, money | Every shop's *aggregates*: takings per day, receipts, credit outstanding, product count and stock value, owner's name and email, live sessions, monthly plan totals, M-Pesa shortcode and whether secrets are in place |
| Can | Run the shop | Add a shop, pause or resume a shop with a reason, end sessions, leave notes, see who is signed in |
| Cannot | See any other shop | See a product or customer *by name*, an individual receipt or sale line, any password, or any M-Pesa passkey or consumer secret |

One address may hold both roles: you sign in at `/login/` and land on the till,
and the console is always at `/admin/` — also reachable from the **Platform
console** link at the foot of your shop's menu. It is deliberately not the
default page: the console is for running the platform, not for a quick check
during a sale.

The boundary is enforced in the database itself, not just hidden in a page:
the console reads three functions (`admin_shops`, `admin_sessions`,
`admin_totals`) that return aggregates only, and the M-Pesa view
(`v_mpesa_tills`) deliberately carries only the shortcode, the environment and
a yes/no "configured" — never the keys. What the console *writes* (a new shop,
a pause, a note) is recorded in the audit log like everything else.

> **An honest note.** The console *does* show money: lifetime takings, today's
> takings, credit outstanding, product count and stock value, a per-shop plan
> price and a total "monthly recurring" figure (the sum of the plan prices of
> active shops), and a 30-day takings table per shop (via **Details**). That is
> the platform's view of a shop — it is how a person running the platform sees
> whether a shop is healthy. What it never shows is *who bought what*: no
> customer names, no product names, no individual receipts. The demo shop in a
> fresh database is exactly what you see: the numbers are seeded fiction, not a
> real shop's records.

---

## Step 1 · Choose the admin address

Pick the email address that will run the platform.

- **One address is enough.** The same address can be both the shop's owner and
  the platform admin. Signing in at `/login/` with an address that owns a shop
  lands you on the till — no separate sign-in, no second inbox, no
  `you+shop@gmail.com` anything. When you want the console, go to `/admin/` or
  use the **Platform console** link in the shop menu.
- **A separate address still works** if you would rather keep the two apart —
  any free address does the job. The shop's own address and the platform
  address may be the same or different; the platform does not care.
- `create_super_admin()` (step 2) makes the address a platform admin. A new
  address becomes a shop-less admin; an address that already owns a shop
  **keeps its shop and becomes both roles** — sign in at `/login/` and you
  land on the till, the console stays at `/admin/`.

If your shop's own address was *already* promoted to admin in the past and it
lost its shop, the fix is one SQL paste — see **"One address was both, and
now it cannot open the shop"** under "If it does not work" below.

---

## Step 2 · Run one line of SQL

You will use the same Neon SQL Editor as in [step 2](02-database-setup.md).

> **A note for databases set up before this update:** the `create_super_admin()`
> stored in those databases detaches the address from its shop. Paste
> `db/005_super_admin_can_own.sql` (next section) once before running
> `create_super_admin()` again, and promotions keep the shop from then on.

### The easy way

1. Open the repository's `db` folder and click **`apply-super-admin.sql`**.
2. Check the email address inside it. The default is
   `admin@shopyangu.co.ke`. To use your own, change the one line that reads:

   ```sql
   perform create_super_admin('admin@shopyangu.co.ke', 'Platform admin');
   ```

   Change the email, and optionally the name. Keep the quotes.

   *(If you would rather generate the file with your address already in it, see
   the terminal version below.)*

3. Copy the whole file, paste into Neon's **SQL Editor**, and click **Run**.
4. You should see **Success** or **APPLIED**.

> **If it says "Already applied", and you changed the email:** it will not have
> taken your change. Run just this one line in the SQL Editor instead:
> ```sql
> select create_super_admin('you@example.com', 'Your Name');
> ```

### The terminal version

```bash
node scripts/build-sql.js --email you@example.com --name "Your Name"
# then open db/apply-super-admin.sql and paste it into Neon
```

### If your database was built before this guide was updated — one extra paste

If you have been running Shop Yangu for a while, the database still enforces
the old rule *"a platform admin belongs to no shop"*, and attaching your admin
to a shop will fail with an error naming `super_admin_has_no_shop` or
`owner_has_shop`. The fix is a one-time paste:

1. In the repository, open **`db/005_super_admin_can_own.sql`**. Click it,
   select All, copy.
2. Neon console (<https://console.neon.tech>) → your project → **SQL Editor**.
3. Paste, click **Run**.
4. You should see **APPLIED.** — or **Already applied**, which means your
   database already had this change.

This is safe to repeat: pasting it a second time changes nothing. Databases
built from a fresh `apply-all.sql` already contain the change and do not need
this paste.

---

## Step 3 · Sign in as the admin

1. Go to `https://your-address/admin/`.
2. Type the admin email address and ask for a code.
3. The code arrives the same way a shop owner's does — so
   [step 4](04-email.md) must be done, or nothing will arrive.
4. Enter it. You are in the console.

### Give the admin a shop (optional)

If the platform itself runs a shop — this shop records its own stock and
sales like any other — the admin address can own it:

1. In the console, click **Add a shop**.
2. Tick **This is my own shop**, type the shop's name and its plan
   (Ksh per month — the console remembers it for the MRR figure).
3. Click **Create the shop**.
4. You are taken to the till with the same sign-in. The console's banner
   ("Open your shop") and the shop menu's **Platform console** link now both
   point at the other side, so nothing is more than one click away.

### Onboard a client shop (the platform's actual job)

1. In the console, click **Add a shop**.
2. Leave **This is my own shop** unticked.
3. Fill in the shop's name, the owner's name and the owner's email, and the
   plan (Ksh per month).
4. Click **Create the shop**.

The console creates the shop, creates the owner's login, and emails the owner
a six-digit code and a one-tap sign-in link. Nobody's password is created or
shared by anyone. If the email cannot be sent (the mailer is not configured),
the shop is **kept**, the console says so, and the fix is to finish
[step 4](04-email.md) and have the owner sign in with a code from `/login/`.

---

## Step 4 · Check what you can and cannot see

Worth doing once, so you know the boundary is real.

- You should see a **platform health strip** (database, email, environment)
  at the top — if either turns red, that is the first thing to fix.
- You should see totals: number of shops, live sessions, today's takings,
  all-time takings, credit outstanding, and **monthly recurring** (the sum of
  the plan prices of active shops).
- Below the totals is **Signed in now** — every device signed in anywhere,
  with **End** to sign one out. Tick **Include ended sessions** to see history.
- Below that is **Client shops** — every shop with its plan price, status,
  live sessions, today's takings and all-time takings, and a **Find a shop**
  box. **Details** opens the 30-day picture for one shop: takings per day,
  product count and stock value, the owner's name and email, the M-Pesa
  shortcode and whether its secrets are configured — and private **notes**
  about the shop, visible to you and other admins.
- **Pause** suspends a shop and signs its devices out at once; the owner sees
  the reason you typed on their sign-in screen. **Resume** undoes it.
- You should **not** find any screen showing a customer's name, a product's
  name, or one shop's individual receipts. There is not one to find — only
  totals, counts and the owner's contact.

---

## ✅ Success looks like this

- [ ] `apply-super-admin.sql` reported **Success** or **APPLIED** (and, for an
      older database, `005_super_admin_can_own.sql` reported **APPLIED**).
- [ ] `/admin/` accepts your admin email and sends a code.
- [ ] After signing in, you see a list of shops and the platform health strip.
- [ ] **Add a shop** creates a client shop; the owner receives a code email.
- [ ] The only money you can see is *totals* — no customer or product names, no individual receipts.

---

## If it does not work

**`create_super_admin` does not exist.** You have not run
[`apply-all.sql`](02-database-setup.md) yet, or it failed. Do that first.

**The code never arrives at `/admin/`.** Email is not set up — that is
[step 4](04-email.md). The admin sign-in uses the same email system.

**"That address is not a platform admin."** The email in the SQL does not match
what you typed, character for character. Run the one-line `select
create_super_admin(...)` again with the exact address.

**One address was both, and now it cannot open the shop.** This happens when
an owner's address was promoted before the both-roles change existed. Sign in
at `/admin/` (it works), and paste `db/005_super_admin_can_own.sql` as
described in step 2 — then, once, in the SQL Editor:

```sql
update logins
   set shop_id = '<the shop id, from `select id, name from shops`>'
 where email = '<your address>';
```

The address keeps its admin role and now owns the shop: next sign-in at
`/login/` lands on the till, and `/admin/` still opens the console.

**I want the admin address to also run the shop.** Add a shop from the console
and tick **This is my own shop** — one click, no SQL.

**I made a typo in the email address.** Run:
```sql
delete from logins where email = 'wrong@example.com' and role = 'super_admin';
```
then add the right one.

**I want a second admin.** Run the same line again with a different address.
There is no limit.

**Can I make myself a shop owner too?** Yes — one address can be both the
platform admin and the owner of a shop. Sign in at `/login/` and you land on
the till; the console is at `/admin/` or behind the **Platform console** link
in your shop's menu. You do not need a second address for it.

---

Next: **[7 · eTIMS and KRA →](07-etims.md)**
