-- ============================================================================
--  Shop Yangu Kenya — one address can be platform admin AND shop owner
--
--  The migration for databases built before the change: db-migrate.js
--  finds this file on its own (db/005_super_admin_can_own.sql), and the
--  header in docs explains the one-time paste into Neon's SQL Editor.
--  Safe to run again: it says "Already applied" and stops.
--
--  Until this runs, the old database still enforces
--  super_admin_has_no_shop, and attaching the platform admin to a shop fails.
-- ============================================================================

create table if not exists app_schema (
  file       text primary key,
  applied_at timestamptz not null default now(),
  checksum   text
);

begin;

do $mig$
begin
  if exists (select 1 from app_schema where file = '005_super_admin_can_own.sql') then
    raise notice 'Already applied — nothing to do.';
    return;
  end if;

  alter table logins drop constraint if exists super_admin_has_no_shop;
  alter table logins drop constraint if exists owner_has_shop;
  alter table logins
    add constraint owner_has_shop
    check (role <> 'owner' or shop_id is not null);

  insert into app_schema (file, checksum, applied_at)
  values ('005_super_admin_can_own.sql', 'owner_has_shop', now());
  raise notice 'APPLIED.';
end
$mig$;

-- The console's "End session" and a pause revoking a shop's sessions need to
-- update sessions in a transaction that set syk.super_admin = 'on'. Without
-- this policy the API role sees zero rows and the update silently does
-- nothing. Idempotent, so pasting the file twice still converges.
drop policy if exists sessions_admin_all on sessions;
create policy sessions_admin_all on sessions
  for all to syk_app
  using (is_super_admin()) with check (is_super_admin());

-- create_super_admin() used to promote an address by DETACHING it from its
-- shop (the old constraint required a super admin to own nothing). That
-- stranded shops. The new version keeps the shop: promoting an address makes
-- it both roles. Paste-in safe: create or replace is idempotent.
create or replace function create_super_admin(p_email text, p_name text default 'Super admin')
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  insert into logins (shop_id, email, name, role, email_verified_at)
  values (null, p_email, p_name, 'super_admin', now())
  on conflict (email) do update
    set role = 'super_admin', email_verified_at = coalesce(logins.email_verified_at, now())
  returning id into v_id;

  return v_id;
end;
$$;

commit;
