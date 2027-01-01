// Balance of one bank account in MaraeHub at a date, the way Xero works it out:
// the account's opening balance, plus money received, minus money spent,
// plus transfers in, minus transfers out, after the opening date and up to
// the date asked for. Pure, so it can be tested without a database.

const cents = n => Math.round(parseFloat(n || 0) * 100);

export function addDaysStr(d, n) {
  const dt = new Date(d + 'T12:00:00');
  dt.setDate(dt.getDate() + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function computeAccountBalance({ accountId, openingBalance, openingDate, endDate, income = [], expenses = [], transfers = [] }) {
  const inWindow = d => d <= endDate && (!openingDate || d > openingDate);
  let c = cents(openingBalance);
  income.forEach(r => { if (inWindow(r.date)) c += cents(r.amount); });
  expenses.forEach(r => { if (inWindow(r.date)) c -= cents(r.amount); });
  transfers.forEach(t => {
    if (!inWindow(t.transfer_date)) return;
    if (t.to_account_id === accountId) c += cents(t.amount);
    if (t.from_account_id === accountId) c -= cents(t.amount);
  });
  return c / 100;
}
