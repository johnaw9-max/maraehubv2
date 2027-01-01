-- Bank accounts, the way Xero has them: each account has a name and an opening
-- balance, and income / expense records can be tagged to the account they went
-- through. Transfers between two of the marae's own accounts are kept in
-- bank_transfers (not income, not expense). All additive: existing records keep
-- bank_account_id null and nothing about them changes.

create table if not exists bank_accounts (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  opening_balance  numeric not null default 0,
  opening_date     date,
  archived         boolean not null default false,
  created_at       timestamptz not null default now()
);
create unique index if not exists bank_accounts_name_key on bank_accounts (lower(name));

create table if not exists bank_transfers (
  id               uuid primary key default gen_random_uuid(),
  transfer_date    date not null,
  amount           numeric not null check (amount > 0),
  from_account_id  uuid not null references bank_accounts(id) on delete restrict,
  to_account_id    uuid not null references bank_accounts(id) on delete restrict,
  description      text,
  created_at       timestamptz not null default now(),
  constraint bank_transfers_different_accounts check (from_account_id <> to_account_id)
);

alter table finance_income   add column if not exists bank_account_id uuid references bank_accounts(id) on delete set null;
alter table finance_expenses add column if not exists bank_account_id uuid references bank_accounts(id) on delete set null;
create index if not exists idx_finance_income_bank_account   on finance_income (bank_account_id);
create index if not exists idx_finance_expenses_bank_account on finance_expenses (bank_account_id);
create index if not exists idx_bank_transfers_date on bank_transfers (transfer_date);

alter table bank_accounts  enable row level security;
alter table bank_transfers enable row level security;

drop policy if exists "Admin trustees can manage bank_accounts" on bank_accounts;
create policy "Admin trustees can manage bank_accounts" on bank_accounts for all to authenticated
  using (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.role = 'trustee' and profiles.trustee_role = 'admin'))
  with check (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.role = 'trustee' and profiles.trustee_role = 'admin'));

drop policy if exists "Admin trustees can manage bank_transfers" on bank_transfers;
create policy "Admin trustees can manage bank_transfers" on bank_transfers for all to authenticated
  using (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.role = 'trustee' and profiles.trustee_role = 'admin'))
  with check (exists (select 1 from profiles where profiles.id = auth.uid() and profiles.role = 'trustee' and profiles.trustee_role = 'admin'));
