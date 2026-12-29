# 6 · The platform console

**Time:** 5 minutes · **Cost:** free · **You need:** steps 1–4 done, and a way
to run one line of SQL

There are two completely different kinds of sign-in in this system, and it is
worth being clear about which is which before you make yourself an admin.

| | A **shop owner** | A **platform admin** |
|---|---|---|
| Signs in at | `/login/` | `/admin/` |
| Sees | One shop: its products, sales, customers, money | Every shop's *aggregates*: takings per day, receipts, credit outstanding, product count and stock value, owner's name and email, live sessions, M-Pesa shortcode and whether secrets are in place |
| Can | Run the shop | Pause a shop, see who is signed in, end their sessions, add notes |
| Cannot | See any other shop | See a product or customer *by name*, an individual receipt or sale line, any password, or any M-Pesa passkey or consumer secret |

That last row is enforced in the database itself, not just hidden in a page:
the console reads three functions (`admin_shops`, `admin_sessions`,
`admin_totals`) that return aggregates only, and the M-Pesa view
(`v_mpesa_tills`) deliberately carries only the shortcode, the environment and
a yes/no "configured" — never the keys.

> **An honest note the older version of this page did not make.** The console
> *does* show money: lifetime takings, today's takings, credit outstanding,
> product count and stock value, and a 30-day takings table per shop (via
> **Details**). That is the platform's view of a shop — it is how a person
> running the platform sees whether a shop is healthy. What it never shows is
> *who bought what*: no customer names, no product names, no individual
> receipts. The demo shop in a fresh database is exactly what you see: the
> numbers are seeded fiction, not a real shop's records.

---

## Step 1 · Choose the admin address

Pick the email address that will run the platform. Use a real one you control —
ideally **not** the address of any shop owner, so the two roles stay separate.

> **If you put your shop's own owner address here, you will be locked out of
> your shop.** `create_super_admin()` sets that login's role to `super_admin` and
> its `shop_id` to *no shop at all* — the database requires a super admin to
> belong to no shop. The address then signs in to `/admin/` and can never open
> the shop, and the shop is left with no owner login. Your inventory is not
> deleted; it is simply unreachable until the address is re-attached.
>
> Two safe ways to choose:
>
> 1. **A second address entirely** — e.g. a free Gmail for the platform.
> 2. **Gmail plus-addressing** — `you+admin@gmail.com` is a different address
>    to Gmail and to this system, and its mail still lands in the same inbox.
>    This is the simplest way to keep one inbox and two roles.
>
> If your shop's own address has already been promoted, re-attach it first:
>
> ```sql
> select id, name from shops;
> update logins set role = 'owner', shop_id = '<the shop id>'
>  where email = 'you@gmail.com';
> ```

Use a platform address, then sign in to the shop at `/login/` with the shop's
address and to the console at `/admin/` with the platform address.

---

## Step 2 · Run one line of SQL

You will use the same Neon SQL Editor as in [step 2](02-database-setup.md).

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

---

## Step 3 · Sign in as the admin

1. Go to `https://your-address/admin/`.
2. Type the admin email address and ask for a code.
3. The code arrives the same way a shop owner's does — so
   [step 4](04-email.md) must be done, or nothing will arrive.
4. Enter it. You are in the console.

---

## Step 4 · Check what you can and cannot see

Worth doing once, so you know the boundary is real.

- You should see a list of shops with their lifetime takings, credit
  outstanding, and whether they are active.
- You should see how many people are signed in, and how many shops exist.
- Open **Details** on a shop: a 30-day takings table, product count and stock
  value, the M-Pesa shortcode and whether its secrets are configured.
- You should **not** find any screen showing a customer's name, a product's
  name, or one shop's individual receipts. There is not one to find — only
  totals, counts and the owner's contact.

---

## ✅ Success looks like this

- [ ] `apply-super-admin.sql` reported **Success** or **APPLIED**.
- [ ] `/admin/` accepts your admin email and sends a code.
- [ ] After signing in, you see a list of shops.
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

**I made a typo in the email address.** Run:
```sql
delete from logins where email = 'wrong@example.com' and role = 'super_admin';
```
then add the right one.

**I want a second admin.** Run the same line again with a different address.
There is no limit.

**Can I make myself a shop owner too?** Yes, but sign in at the right door:
owners use `/login/`, admins use `/admin/`. The same email can be both, with
two separate sign-ins.

---

Next: **[7 · eTIMS and KRA →](07-etims.md)**
