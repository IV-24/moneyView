-- supabase/schema.sql
--
-- Full schema for Money View, reconstructed from every table/column the
-- application code reads or writes. Run this once against a fresh Supabase
-- project (SQL Editor -> paste -> Run, or `supabase db push` if you prefer
-- migrations) to get a working backend.
--
-- Design notes:
--   * Everything lives in a dedicated `money_view` schema so it stays out
--     of the way of anything else in the same Postgres instance. Add
--     `money_view` to Project Settings -> API -> "Exposed schemas" so
--     PostgREST (and therefore supabase-js) can see it.
--   * This models a single shared household: every authenticated user can
--     read and write all financial data (there's no per-row tenant
--     isolation on transactions/accounts/budgets/etc.). `household_member`
--     just tags *whose* spending a transaction is for display purposes,
--     it isn't a security boundary. If you need multi-tenant isolation
--     (separate, unrelated users who shouldn't see each other's data),
--     add a `user_id` / `household_id` column to every table below and
--     scope the RLS policies to it instead.
--   * `plaid_items` and `plaid_link_sessions` are the one exception: they
--     stay scoped to the user who created them, matching the ownership
--     checks already in the API routes.

create schema if not exists money_view;

grant usage on schema money_view to authenticated, service_role;
alter default privileges in schema money_view grant all on tables to authenticated, service_role;
alter default privileges in schema money_view grant all on sequences to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Household members (maps an auth.users row to a display name for
-- attributing transactions to a person in a shared household).
-- ---------------------------------------------------------------------------
create table money_view.household_members (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Plaid connections. Owned by the user who linked them.
-- ---------------------------------------------------------------------------
create table money_view.plaid_items (
  item_id          text primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  access_token     text not null,
  institution_name text,
  created_at       timestamptz not null default now()
);

create index plaid_items_user_id_idx on money_view.plaid_items (user_id);

create table money_view.plaid_link_sessions (
  link_token text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'completed')),
  created_at timestamptz not null default now()
);

create index plaid_link_sessions_user_id_idx on money_view.plaid_link_sessions (user_id);

create table money_view.plaid_sync_cursors (
  item_id    text primary key references money_view.plaid_items (item_id) on delete cascade,
  cursor     text,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Accounts and their point-in-time balances, refreshed by the sync job.
-- ---------------------------------------------------------------------------
create table money_view.accounts (
  account_id         text primary key,
  item_id            text references money_view.plaid_items (item_id) on delete cascade,
  name               text not null,
  official_name      text,
  mask               text,
  type               text not null,
  subtype            text,
  current_balance    numeric,
  available_balance  numeric,
  credit_limit       numeric,
  iso_currency_code  text,
  institution_name   text,
  updated_at         timestamptz not null default now()
);

create table money_view.liabilities_credit (
  account_id                 text primary key references money_view.accounts (account_id) on delete cascade,
  last_statement_balance     numeric,
  last_statement_issue_date  date,
  minimum_payment_amount     numeric,
  next_payment_due_date      date,
  last_payment_amount        numeric,
  last_payment_date          date,
  is_overdue                 boolean,
  aprs                       jsonb,
  updated_at                 timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Investments.
-- ---------------------------------------------------------------------------
create table money_view.securities (
  security_id         text primary key,
  name                text,
  ticker_symbol       text,
  type                text,
  close_price         numeric,
  close_price_as_of   date,
  iso_currency_code   text,
  updated_at          timestamptz not null default now()
);

create table money_view.investment_holdings (
  account_id                 text not null references money_view.accounts (account_id) on delete cascade,
  security_id                text not null references money_view.securities (security_id) on delete cascade,
  quantity                   numeric not null,
  institution_price          numeric,
  institution_price_as_of    date,
  institution_value          numeric,
  cost_basis                 numeric,
  iso_currency_code          text,
  updated_at                 timestamptz not null default now(),
  primary key (account_id, security_id)
);

-- ---------------------------------------------------------------------------
-- Transaction ingestion: raw upload batches -> raw rows -> normalized rows.
-- Kept as three tables (rather than writing straight to `transactions`) so
-- every import — Plaid sync or a manual CSV upload you build later — has
-- an auditable batch/raw trail behind the normalized row.
-- ---------------------------------------------------------------------------
create table money_view.upload_batches (
  id          uuid primary key default gen_random_uuid(),
  source      text not null,
  uploaded_by uuid references auth.users (id) on delete set null,
  mode        text not null default 'append' check (mode in ('append', 'replace')),
  row_count   integer not null default 0,
  notes       text,
  created_at  timestamptz not null default now()
);

create table money_view.raw_transactions (
  id                    uuid primary key default gen_random_uuid(),
  batch_id              uuid references money_view.upload_batches (id) on delete cascade,
  source                text not null,
  source_account        text,
  raw_date              date,
  raw_description       text,
  raw_amount            text,
  raw_payload           jsonb,
  plaid_transaction_id  text unique,
  institution_name      text,
  created_at            timestamptz not null default now()
);

create table money_view.transactions (
  id                    uuid primary key default gen_random_uuid(),
  raw_transaction_id    uuid references money_view.raw_transactions (id) on delete set null,
  batch_id              uuid references money_view.upload_batches (id) on delete set null,
  txn_date              date not null,
  posted_date           date,
  amount                numeric not null,
  description           text not null,
  merchant              text,
  category              text,
  subcategory           text,
  account               text not null,
  account_type          text,
  account_subtype       text,
  institution_name      text,
  source                text not null default 'manual',
  is_transfer           boolean not null default false,
  is_excluded           boolean not null default false,
  household_member      uuid references money_view.household_members (user_id) on delete set null,
  tags                  text[],
  plaid_transaction_id  text unique,
  created_at            timestamptz not null default now()
);

create index transactions_txn_date_idx on money_view.transactions (txn_date desc);
create index transactions_is_excluded_idx on money_view.transactions (is_excluded);
create index transactions_household_member_idx on money_view.transactions (household_member);

-- ---------------------------------------------------------------------------
-- Budgets: a monthly limit per category, effective over a date range.
-- ---------------------------------------------------------------------------
create table money_view.budgets (
  id              uuid primary key default gen_random_uuid(),
  category        text not null,
  monthly_limit   numeric not null,
  effective_from  date not null default current_date,
  effective_to    date,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Manually tracked real estate, folded into net worth alongside accounts.
-- ---------------------------------------------------------------------------
create table money_view.properties (
  id                 uuid primary key default gen_random_uuid(),
  address            text not null,
  property_type      text not null default 'primary_residence',
  purchase_price     numeric,
  purchase_date      date,
  current_value      numeric not null,
  value_source       text not null default 'manual' check (value_source in ('manual', 'rentcast')),
  value_updated_at   timestamptz not null default now(),
  mortgage_balance   numeric,
  notes              text,
  created_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row Level Security.
-- ---------------------------------------------------------------------------
alter table money_view.household_members enable row level security;
alter table money_view.plaid_items enable row level security;
alter table money_view.plaid_link_sessions enable row level security;
alter table money_view.plaid_sync_cursors enable row level security;
alter table money_view.accounts enable row level security;
alter table money_view.liabilities_credit enable row level security;
alter table money_view.securities enable row level security;
alter table money_view.investment_holdings enable row level security;
alter table money_view.upload_batches enable row level security;
alter table money_view.raw_transactions enable row level security;
alter table money_view.transactions enable row level security;
alter table money_view.budgets enable row level security;
alter table money_view.properties enable row level security;

-- Shared household data: any signed-in user of this project can read/write.
create policy "authenticated read/write" on money_view.household_members for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.accounts for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.liabilities_credit for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.securities for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.investment_holdings for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.upload_batches for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.raw_transactions for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.transactions for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.budgets for all to authenticated using (true) with check (true);
create policy "authenticated read/write" on money_view.properties for all to authenticated using (true) with check (true);

-- Owner-scoped: users only see/manage the Plaid connections they created.
-- (plaid_sync_cursors has no user_id of its own — it inherits scope from
-- its parent plaid_items row via the subquery.)
create policy "owner read/write" on money_view.plaid_items for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "owner read/write" on money_view.plaid_link_sessions for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "owner read/write" on money_view.plaid_sync_cursors for all to authenticated using (
  exists (select 1 from money_view.plaid_items i where i.item_id = plaid_sync_cursors.item_id and i.user_id = auth.uid())
) with check (
  exists (select 1 from money_view.plaid_items i where i.item_id = plaid_sync_cursors.item_id and i.user_id = auth.uid())
);

-- The scheduled sync job and the webhook route use the service role key,
-- which bypasses RLS entirely, so they don't need policies of their own.
