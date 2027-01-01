-- Bank accounts get their own ledger account (Xero style), so the ledger and
-- the reports show each bank account separately, and a transfer between two
-- accounts can be posted to it.
-- Additive: a nullable link on bank_accounts, and the journal source list also
-- accepts 'bank_transfers'. Nothing existing is changed or removed.

alter table bank_accounts
  add column if not exists gl_account_id uuid references gl_accounts(id) on delete set null;

alter table gl_journal_entries drop constraint if exists gl_journal_entries_source_table_check;
alter table gl_journal_entries add constraint gl_journal_entries_source_table_check
  check (source_table is null or source_table = any (array['finance_income', 'finance_expenses', 'bank_transfers']));
