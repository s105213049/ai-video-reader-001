-- M2: Stripe credits system.
-- 30 free credits on signup, 1 credit = 1 minute of video, three Stripe tiers.
-- Credits only change through the two SECURITY DEFINER functions below, so the
-- ledger row and the balance update always land together (one transaction).

-- 0. profiles (did not exist after M1)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  credits_balance numeric not null default 30,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "users read own profile" on public.profiles;
create policy "users read own profile" on public.profiles
  for select using (auth.uid() = id);

-- 1. Ledger
create table if not exists public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric not null,
  type text not null check (type in ('purchase', 'deduction', 'signup_bonus', 'admin_grant')),
  description text,
  job_id uuid references public.jobs(id) on delete set null,
  stripe_payment_intent_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_credit_transactions_user_id
  on public.credit_transactions (user_id, created_at desc);

-- Idempotency: one purchase row per Stripe payment_intent (duplicate webhooks are no-ops)
create unique index if not exists uniq_credit_tx_payment_intent
  on public.credit_transactions (stripe_payment_intent_id)
  where stripe_payment_intent_id is not null;

-- One real deduction per job (amount < 0); the 0-amount "insufficient" notes don't count
create unique index if not exists uniq_credit_tx_job_deduction
  on public.credit_transactions (job_id)
  where type = 'deduction' and amount < 0;

alter table public.credit_transactions enable row level security;

drop policy if exists "users read own transactions" on public.credit_transactions;
create policy "users read own transactions" on public.credit_transactions
  for select using (auth.uid() = user_id);

-- 2. Product catalog (credits per tier live here, not in Stripe metadata)
create table if not exists public.credit_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  credits numeric not null,
  price_usd numeric not null,
  stripe_price_id text unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.credit_products enable row level security;

drop policy if exists "signed-in users read active products" on public.credit_products;
create policy "signed-in users read active products" on public.credit_products
  for select to authenticated using (active = true);

-- Stripe sandbox prices (account "GO 沙盒")
insert into public.credit_products (name, credits, price_usd, stripe_price_id) values
  ('10 Credits', 10, 10.00, 'price_1UjXmvDW4GkKo29BkESXL4At'),
  ('45 Credits', 45, 30.00, 'price_1UjXmvDW4GkKo29BgPdWwv6e'),
  ('90 Credits', 90, 60.00, 'price_1UjXmwDW4GkKo29BHtWLEUth')
on conflict (stripe_price_id) do nothing;

-- 3. Credit functions (service role only)
-- Purchase: insert ledger row + add to balance. Returns false for a duplicate payment_intent.
create or replace function public.grant_purchase_credits(
  p_user_id uuid,
  p_credits numeric,
  p_payment_intent_id text,
  p_description text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.credit_transactions (user_id, amount, type, description, stripe_payment_intent_id)
    values (p_user_id, p_credits, 'purchase', p_description, p_payment_intent_id)
    on conflict (stripe_payment_intent_id) where stripe_payment_intent_id is not null do nothing;
  if not found then
    return false;
  end if;

  insert into public.profiles (id, credits_balance) values (p_user_id, 0)
    on conflict (id) do nothing;
  update public.profiles set credits_balance = credits_balance + p_credits where id = p_user_id;
  return true;
end;
$$;

-- Deduction on job done: insert ledger row + subtract from balance (floored at 0).
-- Returns false if this job was already charged.
create or replace function public.deduct_job_credits(
  p_user_id uuid,
  p_job_id uuid,
  p_minutes numeric,
  p_description text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.credit_transactions (user_id, amount, type, description, job_id)
    values (p_user_id, -p_minutes, 'deduction', p_description, p_job_id)
    on conflict (job_id) where type = 'deduction' and amount < 0 do nothing;
  if not found then
    return false;
  end if;

  update public.profiles
    set credits_balance = greatest(0, credits_balance - p_minutes)
    where id = p_user_id;
  return true;
end;
$$;

revoke all on function public.grant_purchase_credits(uuid, numeric, text, text) from public, anon, authenticated;
revoke all on function public.deduct_job_credits(uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.grant_purchase_credits(uuid, numeric, text, text) to service_role;
grant execute on function public.deduct_job_credits(uuid, uuid, numeric, text) to service_role;

-- 4. Signup trigger: profile + 30-credit welcome bonus
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, credits_balance)
    values (new.id, new.email, 30)
    on conflict (id) do nothing;
  insert into public.credit_transactions (user_id, amount, type, description)
    values (new.id, 30, 'signup_bonus', 'Welcome bonus — 30 free credits');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5. Backfill existing users: profile + signup bonus
insert into public.profiles (id, email, credits_balance)
  select u.id, u.email, 30 from auth.users u
  on conflict (id) do nothing;

insert into public.credit_transactions (user_id, amount, type, description)
  select u.id, 30, 'signup_bonus', 'Welcome bonus — 30 free credits (backfilled)'
  from auth.users u
  where not exists (
    select 1 from public.credit_transactions ct
    where ct.user_id = u.id and ct.type = 'signup_bonus'
  );

-- 6. New terminal job status (keeps M1's 'transcribe' spelling)
alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs add constraint jobs_status_check
  check (status in ('pending', 'downloading', 'transcribe', 'done', 'insufficient_credits'));

-- 7. handle_new_user is only for the auth trigger — not callable via the REST API
revoke execute on function public.handle_new_user() from public, anon, authenticated;
