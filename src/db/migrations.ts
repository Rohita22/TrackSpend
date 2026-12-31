/** Numbered migrations. Never edit one that has shipped; add a new one. The number is `PRAGMA user_version`. */

const date = (col: string) => `CHECK (${col} GLOB '????-??-??')`;
const flag = (col: string) => `${col} INTEGER NOT NULL DEFAULT 0 CHECK (${col} IN (0,1))`;
const DIRECTION = "direction TEXT NOT NULL CHECK (direction IN ('in','out'))";
const TREATMENT =
  "treatment TEXT NOT NULL DEFAULT 'normal' CHECK (treatment IN ('normal','investment','pass_through','own_transfer','payback'))";
const NEEDS_CATEGORY = "CHECK (category_id IS NOT NULL OR treatment NOT IN ('normal','investment'))";
const INV_HEAD = `
  id INTEGER PRIMARY KEY,
  import_id INTEGER REFERENCES imports(id) ON DELETE CASCADE,
  ${flag("edited")},
  seq INTEGER,
  import_key TEXT`;

const INVESTMENT_CATEGORY = "(SELECT id FROM categories WHERE system_key = 'investment')";

/** Category "Investment" and treatment `investment` always go together. */
const investmentPair = (table: string) =>
  ["INSERT", "UPDATE OF category_id, treatment"]
    .map(
      (event, i) => `
CREATE TRIGGER ${table}_investment_${i} BEFORE ${event} ON ${table}
WHEN (NEW.treatment = 'investment') <> (NEW.category_id IS ${INVESTMENT_CATEGORY})
BEGIN SELECT RAISE(ABORT, 'Investment category and investment treatment go together'); END;`,
    )
    .join("\n");

/** Rows an import found already recorded. Ids can be reused after a delete, so entries go with their row. */
const MATCHED_TABLES = ["transactions", "trades", "inv_deposits", "inv_rebates", "inv_fx", "inv_dividends"];
const importMatches = `
CREATE TABLE import_matches (
  id INTEGER PRIMARY KEY,
  import_id INTEGER NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL CHECK (table_name IN (${MATCHED_TABLES.map((t) => `'${t}'`).join(",")})),
  row_id INTEGER NOT NULL,
  UNIQUE (table_name, row_id, import_id)
) STRICT;
CREATE INDEX import_matches_import ON import_matches(import_id);
${MATCHED_TABLES.map((t) => `
CREATE TRIGGER ${t}_unmatch AFTER DELETE ON ${t}
BEGIN DELETE FROM import_matches WHERE table_name = '${t}' AND row_id = OLD.id; END;`).join("")}
`;

const paybackChecks = (exceptOld: string) => `
  SELECT RAISE(ABORT, 'A payback must be money in')
    WHERE (SELECT direction FROM transactions WHERE id = NEW.payback_tx_id) IS NOT 'in';
  SELECT RAISE(ABORT, 'An expense must be money out')
    WHERE (SELECT direction FROM transactions WHERE id = NEW.expense_tx_id) IS NOT 'out';
  SELECT RAISE(ABORT, 'Linked amounts exceed the payback')
    WHERE NEW.amount_cents + (SELECT COALESCE(SUM(amount_cents),0) FROM payback_links
            WHERE payback_tx_id = NEW.payback_tx_id ${exceptOld})
        > (SELECT amount_cents FROM transactions WHERE id = NEW.payback_tx_id);
  SELECT RAISE(ABORT, 'Linked amounts exceed the expense')
    WHERE NEW.amount_cents + (SELECT COALESCE(SUM(amount_cents),0) FROM payback_links
            WHERE expense_tx_id = NEW.expense_tx_id ${exceptOld})
        > (SELECT amount_cents FROM transactions WHERE id = NEW.expense_tx_id);`;

// In display order; the position gives the sort and the palette slot.
const SPENDING: [string, string | null][] = [
  ["Food & Drinks", null], ["Groceries", null], ["Transport", null], ["Shopping", null],
  ["Personal Care", null], ["Entertainment", null], ["Subscriptions & Phone", null],
  ["Driving Lessons", null], ["Gifts", null], ["Family & Friends", null], ["Cash", "cash"],
  ["Investment", "investment"], ["Fees", "fees"], ["Miscellaneous", "misc_out"],
];
const INCOME: [string, string | null][] = [
  ["Salary", null], ["Family", null], ["Interest & Cashback", "interest"], ["Miscellaneous", "misc_in"],
];

const seed = [...SPENDING.map((c) => [...c, "spending"]), ...INCOME.map((c) => [...c, "income"])]
  .map(([name, key, kind], i) =>
    `INSERT INTO categories (name, kind, color, sort, system_key) VALUES ('${name}', '${kind}', 'cat-${i + 1}', ${i + 1}, ${key ? `'${key}'` : "NULL"});`,
  )
  .join("\n");

const V1 = `
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  bank TEXT NOT NULL,
  name TEXT NOT NULL,
  number_hash TEXT NOT NULL CHECK (length(number_hash) = 64),
  last4 TEXT NOT NULL CHECK (length(last4) <= 4),
  currency TEXT NOT NULL,
  UNIQUE (number_hash, currency)
) STRICT;

CREATE TABLE imports (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('ocbc','dbs','tiger')),
  file_name TEXT NOT NULL,
  file_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','saved')),
  period_start TEXT NOT NULL ${date("period_start")},
  period_end TEXT NOT NULL ${date("period_end")},
  parsed_json TEXT NOT NULL,
  edited_json TEXT,
  ${flag("overridden")},
  override_reason TEXT,
  created_at TEXT NOT NULL,
  saved_at TEXT
) STRICT;

CREATE TABLE statement_periods (
  id INTEGER PRIMARY KEY,
  import_id INTEGER NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  period_start TEXT NOT NULL ${date("period_start")},
  period_end TEXT NOT NULL ${date("period_end")},
  opening_cents INTEGER NOT NULL,
  closing_cents INTEGER NOT NULL,
  UNIQUE (import_id, account_id)
) STRICT;

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE CHECK (length(trim(name)) > 0),
  kind TEXT NOT NULL CHECK (kind IN ('spending','income')),
  color TEXT NOT NULL,
  sort INTEGER NOT NULL,
  ${flag("archived")},
  system_key TEXT UNIQUE CHECK (system_key IN ('investment','cash','fees','interest','misc_out','misc_in')),
  UNIQUE (kind, name),
  CHECK (system_key IS NULL OR archived = 0)
) STRICT;

CREATE TABLE merchants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind TEXT NOT NULL CHECK (kind IN ('person','business','system')),
  ${flag("kind_locked")},
  ${flag("always_ask")}
) STRICT;

CREATE TABLE merchant_aliases (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE people (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0)
) STRICT;

CREATE TABLE tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0)
) STRICT;

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  import_id INTEGER REFERENCES imports(id) ON DELETE CASCADE,
  seq INTEGER,
  date TEXT NOT NULL ${date("date")},
  value_date TEXT ${date("value_date")},
  purchase_date TEXT ${date("purchase_date")},
  ${DIRECTION},
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  balance_cents INTEGER,
  merchant_id INTEGER REFERENCES merchants(id),
  bank_type TEXT NOT NULL DEFAULT '',
  payment_type TEXT NOT NULL DEFAULT '',
  raw_text TEXT NOT NULL DEFAULT '',
  original_currency TEXT,
  original_amount TEXT,
  fee_for_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (status IN ('unreviewed','filed')),
  filed_by TEXT CHECK (filed_by IN ('user','auto')),
  reason TEXT,
  category_id INTEGER REFERENCES categories(id),
  ${TREATMENT},
  person_id INTEGER REFERENCES people(id),
  note TEXT,
  ${flag("auto_filed_at_import")},
  skipped_at TEXT
) STRICT;

CREATE TABLE transaction_tags (
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (transaction_id, tag_id)
) STRICT;

CREATE TABLE splits (
  id INTEGER PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  note TEXT
) STRICT;

CREATE TABLE payback_links (
  id INTEGER PRIMARY KEY,
  payback_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  expense_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  UNIQUE (payback_tx_id, expense_tx_id)
) STRICT;

CREATE TABLE rules (
  id INTEGER PRIMARY KEY,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  ${DIRECTION},
  category_id INTEGER REFERENCES categories(id),
  ${TREATMENT},
  set_on TEXT NOT NULL ${date("set_on")},
  UNIQUE (merchant_id, direction),
  ${NEEDS_CATEGORY}
) STRICT;

CREATE TABLE filings (
  id INTEGER PRIMARY KEY,
  transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  ${DIRECTION},
  category_id INTEGER REFERENCES categories(id),
  ${TREATMENT},
  date TEXT NOT NULL ${date("date")},
  ${flag("teaches")},
  ${NEEDS_CATEGORY}
) STRICT;

CREATE TABLE transfer_pairs (
  id INTEGER PRIMARY KEY,
  out_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  in_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('confirmed','dismissed')),
  UNIQUE (out_tx_id, in_tx_id)
) STRICT;

CREATE TABLE trades (${INV_HEAD},
  traded_at TEXT NOT NULL,
  us_date TEXT NOT NULL ${date("us_date")},
  settle_date TEXT ${date("settle_date")},
  ticker TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  side TEXT NOT NULL CHECK (side IN ('buy','sell')),
  shares TEXT NOT NULL,
  price TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  commission_cents INTEGER NOT NULL DEFAULT 0,
  platform_fee_cents INTEGER NOT NULL DEFAULT 0,
  settlement_fee_cents INTEGER NOT NULL DEFAULT 0,
  other_fee_cents INTEGER NOT NULL DEFAULT 0,
  gst_cents INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE inv_deposits (${INV_HEAD},
  date TEXT NOT NULL ${date("date")},
  currency TEXT NOT NULL DEFAULT 'SGD',
  amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0)
) STRICT;

CREATE TABLE inv_rebates (${INV_HEAD},
  date TEXT NOT NULL ${date("date")},
  type TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  amount_cents INTEGER NOT NULL,
  ticker TEXT,
  suggested_ticker TEXT
) STRICT;

CREATE TABLE inv_fx (${INV_HEAD},
  traded_at TEXT NOT NULL,
  us_date TEXT NOT NULL ${date("us_date")},
  sgd_out_cents INTEGER NOT NULL,
  usd_in_cents INTEGER NOT NULL,
  usd_quantity TEXT NOT NULL,
  rate TEXT NOT NULL
) STRICT;

CREATE TABLE inv_dividends (${INV_HEAD},
  date TEXT NOT NULL ${date("date")},
  ticker TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  gross_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL,
  net_cents INTEGER NOT NULL
) STRICT;

CREATE TABLE deposit_matches (
  id INTEGER PRIMARY KEY,
  deposit_id INTEGER NOT NULL UNIQUE REFERENCES inv_deposits(id) ON DELETE CASCADE,
  tx_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  ${flag("manual")}
) STRICT;

CREATE TABLE undo_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  entry TEXT NOT NULL
) STRICT;

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE INDEX tx_date ON transactions(date, id);
CREATE INDEX tx_account_date ON transactions(account_id, date);
CREATE INDEX tx_direction_date ON transactions(direction, treatment, date);
CREATE INDEX tx_import ON transactions(import_id);
CREATE INDEX tx_category ON transactions(category_id, date);
CREATE INDEX tx_merchant ON transactions(merchant_id, direction, status);
CREATE INDEX tx_person ON transactions(person_id);
CREATE INDEX tx_status ON transactions(status);
CREATE INDEX tx_amount ON transactions(amount_cents);
CREATE INDEX tx_payment_type ON transactions(payment_type);
CREATE INDEX tx_fee_for ON transactions(fee_for_tx_id);
CREATE INDEX tx_tags_tag ON transaction_tags(tag_id);
CREATE INDEX splits_tx ON splits(transaction_id);
CREATE INDEX splits_category ON splits(category_id);
CREATE INDEX payback_expense ON payback_links(expense_tx_id);
CREATE INDEX aliases_merchant ON merchant_aliases(merchant_id);
CREATE INDEX filings_merchant ON filings(merchant_id, direction, teaches);
CREATE INDEX filings_category ON filings(category_id);
CREATE INDEX rules_category ON rules(category_id);
CREATE INDEX periods_account ON statement_periods(account_id, period_end);
CREATE INDEX pairs_in ON transfer_pairs(in_tx_id);
CREATE UNIQUE INDEX pairs_confirmed_out ON transfer_pairs(out_tx_id) WHERE status = 'confirmed';
CREATE UNIQUE INDEX pairs_confirmed_in ON transfer_pairs(in_tx_id) WHERE status = 'confirmed';
CREATE INDEX trades_import ON trades(import_id);
CREATE INDEX trades_ticker ON trades(ticker, traded_at);
CREATE INDEX deposits_import ON inv_deposits(import_id);
CREATE INDEX rebates_import ON inv_rebates(import_id);
CREATE INDEX fx_import ON inv_fx(import_id);
CREATE INDEX dividends_import ON inv_dividends(import_id);

CREATE TRIGGER payback_insert BEFORE INSERT ON payback_links
BEGIN${paybackChecks("")}
END;

CREATE TRIGGER payback_update BEFORE UPDATE ON payback_links
BEGIN${paybackChecks("AND id <> OLD.id")}
END;

CREATE TRIGGER tx_payback_limits BEFORE UPDATE OF amount_cents, direction ON transactions
BEGIN
  SELECT RAISE(ABORT, 'Linked amounts exceed the payback')
    WHERE NEW.amount_cents < (SELECT COALESCE(SUM(amount_cents),0) FROM payback_links WHERE payback_tx_id = OLD.id);
  SELECT RAISE(ABORT, 'Linked amounts exceed the expense')
    WHERE NEW.amount_cents < (SELECT COALESCE(SUM(amount_cents),0) FROM payback_links WHERE expense_tx_id = OLD.id);
  SELECT RAISE(ABORT, 'A payback must be money in')
    WHERE NEW.direction <> 'in' AND EXISTS (SELECT 1 FROM payback_links WHERE payback_tx_id = OLD.id);
  SELECT RAISE(ABORT, 'An expense must be money out')
    WHERE NEW.direction <> 'out' AND EXISTS (SELECT 1 FROM payback_links WHERE expense_tx_id = OLD.id);
END;

CREATE TRIGGER tx_split_total BEFORE UPDATE OF amount_cents ON transactions
WHEN NEW.amount_cents <> OLD.amount_cents AND EXISTS (SELECT 1 FROM splits WHERE transaction_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'Splits must add up to the amount'); END;

CREATE TRIGGER tx_split_investment BEFORE UPDATE OF treatment ON transactions
WHEN NEW.treatment = 'investment' AND EXISTS (SELECT 1 FROM splits WHERE transaction_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'Investment cannot be split'); END;

CREATE TRIGGER split_investment_insert BEFORE INSERT ON splits
WHEN NEW.category_id IS ${INVESTMENT_CATEGORY}
  OR (SELECT treatment FROM transactions WHERE id = NEW.transaction_id) = 'investment'
BEGIN SELECT RAISE(ABORT, 'Investment cannot be split'); END;

CREATE TRIGGER split_investment_update BEFORE UPDATE OF category_id ON splits
WHEN NEW.category_id IS ${INVESTMENT_CATEGORY}
BEGIN SELECT RAISE(ABORT, 'Investment cannot be split'); END;
${investmentPair("transactions")}
${investmentPair("rules")}
${investmentPair("filings")}

CREATE TRIGGER pair_insert BEFORE INSERT ON transfer_pairs
WHEN (SELECT direction FROM transactions WHERE id = NEW.out_tx_id) IS NOT 'out'
  OR (SELECT direction FROM transactions WHERE id = NEW.in_tx_id) IS NOT 'in'
BEGIN SELECT RAISE(ABORT, 'A transfer pairs money out with money in'); END;

${importMatches}
${seed}
`;

export const MIGRATIONS: readonly string[] = [V1];
export const SCHEMA_VERSION = MIGRATIONS.length;
