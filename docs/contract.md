# Contract between the parts

Types are in `src/shared/types.ts`, money helpers in `src/shared/money.ts`. Only the lead edits this file and `src/shared/`.

## 1. Module interfaces

```ts
// src/parsers/index.ts
extractPages(pdf: Uint8Array): Promise<PageText[]>            // positioned text; PageText is defined in src/parsers
detectType(pages): StatementType | "picture" | null           // "picture" = PDF without text, e.g. DBS Transaction History
parseStatement(pdf: Uint8Array): Promise<ParsedStatement>     // throws StatementError { code: UploadResult code, message }
checkStatement(s: ParsedStatement): CheckResult[]             // also used after the user edits rows
findDuplicates(rows: ParsedBankRow[], existing: ExistingRow[]): { rowSeq: number; existingTxId: number }[]
// ExistingRow = { id, date, direction, amountCents, rawText, balanceCents }, same account only. Multiset matching:
// each existing row can absorb one new row, so genuine repeats are kept.

// src/learning/index.ts   (pure functions, no database, no clock)
cleanMerchant(input: { rawText: string; bankType: string; direction: Direction }): CleanedMerchant
decide(input: { direction: Direction; cleaned: CleanedMerchant; known: MerchantKnowledge | null;
  others: MerchantKnowledge[];           // every other merchant with a rule or filings, for similar names
  systemCategories: { investment: number; cash: number; fees: number; interest: number };
  categoryName: (id: number) => string }): Decision
similarMerchant(key: string, others: MerchantKnowledge[]): { match: MerchantKnowledge; score: number } | null

// src/db/index.ts
openDb(file?: string): Database        // default: $TRACKSPEND_DATA_DIR/tracker.db, else ./data/tracker.db. Runs migrations.
getDb(): Database                      // one shared connection per process; survives dev hot reload
closeDb(): void
// src/db/repo/*.ts: typed query functions that take the Database as first argument
// src/db/backup.ts: createBackup(reason), listBackups(), validateBackup(file), restoreBackup(file), pruneBackups(20)
//   folder: $TRACKSPEND_BACKUP_DIR, else ./backups
```

Tests set `TRACKSPEND_DATA_DIR` and `TRACKSPEND_BACKUP_DIR` to a temporary folder.

## 2. Tables

All ids INTEGER PRIMARY KEY. Money columns end in `_cents` and are INTEGER. Booleans are 0/1 with a CHECK.

| Table | Columns that matter |
|---|---|
| `accounts` | bank, name, number_hash (SHA-256 of bank + digits, UNIQUE with currency), last4, currency. The full number is never stored. |
| `imports` | type, file_name, file_hash (UNIQUE), status draft/saved, period_start, period_end, parsed_json (original), edited_json (after corrections, null if none), overridden, override_reason, created_at, saved_at |
| `statement_periods` | import_id, account_id, period_start, period_end, opening_cents, closing_cents |
| `categories` | name (UNIQUE per kind, case-insensitive), kind, color, sort, archived, system_key |
| `merchants` | name, kind, kind_locked (user corrected it), always_ask |
| `merchant_aliases` | key UNIQUE, merchant_id. Merging moves aliases, so the merge is remembered. |
| `rules` | merchant_id + direction UNIQUE, category_id, treatment, set_on. Only explicit rules. |
| `filings` | transaction_id, merchant_id, direction, category_id, treatment, date, teaches. Written when the user files; "just this one" writes teaches = 0. Setting or deleting a rule turns off older teaching filings. |
| `people`, `tags`, `transaction_tags` | names UNIQUE, case-insensitive |
| `transactions` | account_id, import_id NULL for manual, seq, date, value_date, purchase_date, direction, amount_cents > 0, balance_cents, merchant_id, bank_type, payment_type, raw_text, original_currency, original_amount, fee_for_tx_id, status, filed_by, reason, category_id, treatment, person_id, note, auto_filed_at_import (kept for the % chart even after a correction), skipped_at |
| `splits` | transaction_id, category_id, amount_cents > 0, note |
| `payback_links` | payback_tx_id + expense_tx_id UNIQUE, amount_cents > 0. Limits enforced in a transaction (and by trigger). |
| `transfer_pairs` | out_tx_id, in_tx_id, status confirmed/dismissed |
| `trades`, `inv_deposits`, `inv_rebates`, `inv_fx`, `inv_dividends` | as the row types in `types.ts`, plus import_id (NULL = by hand) and edited |
| `deposit_matches` | deposit_id UNIQUE, tx_id UNIQUE NULL, manual |
| `undo_log` | one JSON entry per review action, for the undo key |
| `settings` | key, value |

Undo of an import deletes its transactions and investment rows by cascade, in one database transaction, after a backup. Merchants, rules and categories stay.

## 3. Money rules (one implementation: `src/server/money.ts`)

- A row counts towards **Spent** when direction = out and treatment = normal. Counted = amount - linked paybacks.
- **Money in**: direction = in and treatment = normal.
- **Invested**: treatment = investment; out adds, in (money back from the broker) subtracts. Never part of Spent or Money in.
- pass_through, own_transfer and payback never count.
- Unreviewed rows count as normal under category `null`, so headline numbers always match the statement. The dashboard says how many there are.
- Category "Investment" and treatment `investment` always go together: setting one sets the other. Investment cannot be a split part.
- Splits add up to the full amount. A payback on a split expense is shared over the parts in proportion (`allocate`).
- Payback money that is not linked yet counts nowhere and is shown as `unlinkedPaybackCents`.
- Grouping uses `date` (bank date). A payback reduces the month of the expense, in the account of the expense.
- Every account-filtered number is a sum over that account's rows, so All = sum of accounts.
- **Previous period**: when the period is whole calendar months (a month, a year, or several months), compare with the same number of calendar months just before it. For any other range, compare with the same number of days just before it.
- `dailySpend`, `byAccount`, `byPaymentType` and `byCategory` each add up to the headline Spent.
- A `categoryId` filter on a split transaction counts only the parts in that category.
- Filters and dashboards share one query builder. For any chart value, `GET /api/transactions` with the matching filter returns rows whose `countedCents` add up to it.

## 4. API

JSON in and out. Errors are `ApiError` with 400 (bad input), 404, 409 (conflict) or 500. Writes need a same-origin request; any Host other than 127.0.0.1 or localhost is refused.

| Method and path | Body or query | Returns |
|---|---|---|
| GET `/api/health` | | `{ ok: true, app: "trackspend" }` |
| POST `/api/imports` | multipart `files` | `UploadResult[]` |
| GET `/api/imports` | | `ImportRecord[]` |
| GET `/api/imports/:id` | | `ImportPreview` |
| PUT `/api/imports/:id/statement` | `ParsedStatement` (corrected) | `ImportPreview`, drafts only |
| POST `/api/imports/:id/save` | `{ override?: boolean, reason?: string }` | `ImportSummary`; 409 when checks fail and no override |
| DELETE `/api/imports/:id` | | discards a draft |
| GET `/api/imports/to-review` | `ids=1,2,3` | `{ toReview: number | null }`: cards after saving these drafts together, so a shop or transfer they share counts once |
| GET `/api/imports/:id/summary` | | `ImportSummary` |
| GET `/api/imports/:id/undo` | | `UndoImpact` |
| POST `/api/imports/:id/undo` | `{ confirm: true }` | `{ backup: string }` |
| GET `/api/review` | `importId?` | `ReviewQueue` |
| POST `/api/review/:txId/file` | `FileInput` | `{ alsoFiled: Transaction[], queue: ReviewQueue }` |
| POST `/api/review/:txId/skip` | | `ReviewQueue`; files the card under Miscellaneous, see section 5 |
| POST `/api/review/:txId/refile` | `FileInput` | `{ alsoFiled: Transaction[], queue: ReviewQueue }`; changes a card filed or skipped earlier (Back in the pop-up), teaches like filing, and can be undone. Rows that were auto-filed because of the earlier answer in this review follow the correction, unless the user changed them since. The body is the whole new answer: anything left out is cleared |
| POST `/api/review/undo` | | `ReviewQueue`; undoes the last filing including what it auto-filed |
| GET `/api/transactions` | `TxFilter`, `limit`, `offset` | `{ rows: Transaction[], total, countedCents, inCents, outCents }` |
| POST `/api/transactions` | `{ accountId, date, direction, amountCents, merchantName } & FileInput` | `Transaction` |
| PATCH `/api/transactions/:id` | `Partial<FileInput> & { merchantName?, scope?: "once" or "always", updatePast?: boolean }`; manual rows also date, amountCents, direction, accountId | `{ tx: Transaction, updatedPast: number }` |
| GET `/api/transactions/:id` | | `Transaction` |
| GET `/api/transactions/:id/past` | `categoryId?`, `treatment?` | `{ count: number }`: how many filed rows "Always" with `updatePast` would change, by the same rule as the change itself |
| DELETE `/api/transactions/:id` | | manual rows only |
| POST `/api/transactions/bulk` | `{ ids, categoryId?, treatment?, addTags?, personName? }` | `{ updated: number }` |
| GET `/api/transactions/export` | `TxFilter` | CSV; text cells that start with `= + - @` are escaped |
| GET `/api/transactions/:id/payback-candidates` | `q?`, `later?`, `earlier?` | `PaybackCandidates`, newest first, from after the payback's date to before it: the nearest `later` and `earlier` ones (30 each unless asked), never less than all of the 10 days after it, and always those already linked (user's feedback: people also pay in advance). `moreLater` and `moreEarlier` bring "Show later" on top and "Show earlier" at the end, 30 more each time. The screens open the list at the payback's date, with later expenses above the line "Paid to you on 12 Oct". Unreviewed expenses are included. `q` searches all of them. Bank fees and ATM withdrawals appear only when searched; own transfers and investments never. `availableCents` does not count this payback's own link |
| GET `/api/transfers/suggestions` | | `TransferSuggestion[]` |
| POST `/api/transfers` | `{ outTxId, inTxId, action: "confirm" or "dismiss" }` | `{ ok: true }` |
| GET, POST `/api/categories`; PATCH `/api/categories/:id` | `{ name, kind, color }`; also `archived`, `sort` | `Category[]` / `Category` |
| POST `/api/categories/:id/merge` | `{ intoId }` | `Category` |
| GET `/api/merchants` | `q?` | `MerchantRow[]` |
| PATCH `/api/merchants/:id` | `{ name?, kind?, alwaysAsk? }` | `MerchantRow` |
| POST `/api/merchants/:id/merge` | `{ intoId }` | `MerchantRow` |
| PUT, DELETE `/api/merchants/:id/rules/:direction` | `{ categoryId, treatment, updatePast? }` | `MerchantRow` |
| GET `/api/suggest` | `type=people or tags or merchants, q` | `{ id, name }[]` |
| GET `/api/accounts`; PATCH `/api/accounts/:id` | `{ name }` | `Account[]` / `Account` |
| GET `/api/dashboard` | `account=all or id, from, to` | `DashboardData` |
| GET `/api/investments` | | `InvestmentsData` |
| POST `/api/investments/:table`; PATCH, DELETE `/api/investments/:table/:id` | the row's editable fields | the row |
| POST `/api/investments/deposits/:id/match` | `{ txId: number or null }` | `DepositRow` |
| GET, POST `/api/backups` | | `BackupInfo[]` / `BackupInfo` |
| GET `/api/backups/export` | | the database as one file |
| POST `/api/backups/restore` | `{ name }` or multipart `file` | `{ restored: true, safetyBackup: string }` |

## 5. Behaviour that several parts rely on

- **Saving an import** (one database transaction, after a backup): insert rows that are not duplicates, find or create merchants by alias key, call `decide` for each, link conversion fees, match Tiger deposits to bank transfers (same amount, within 2 days, each used once, closest date first; run again whenever either side is imported).
- **Filing a card** writes a filing, then runs `decide` again for the remaining unreviewed rows of that merchant and direction, and files those that now qualify.
- `importId = null` with `rawText = ""` marks a transaction added by hand.
- A person is never auto-filed: not by history, not by a rule, not by "Always". The UI does not offer "Always" for a person.
- **Rebates**: `ticker` is filled in only when one ticker was traded on that US date. Otherwise `suggestedTicker` holds a guess for the user to confirm.
- **FIFO** sells reduce shares and invested by the cost of the oldest shares. Fees stay in the ticker's fee total.
- **Auto-filed %** = rows filed without a question / all rows of the month. Rows that were auto-filed during review, after the first card of the same merchant, count as auto-filed. A later correction does not change it (`auto_filed_at_import` means "was auto-filed").
- **Overlapping Tiger statements**: rows already recorded are not added again. Multiset matching like bank rows, on every printed value: trades (instant, ticker, side, shares, price, amount), conversions (instant, both amounts), deposits, rebates and dividends (date, type or ticker, currency, amount). Compare with what was imported, so a row edited by hand is still recognised.
- A treatment without a category can be learned too: a business always filed as pass-through is auto-filed so. Own transfer and payback always ask, because they need a partner row.
- Changing a treatment away from payback, or an expense's treatment away from normal, removes its payback links. Changing it away from own transfer removes the confirmed pair.
- Undoing or changing one side of a confirmed own transfer sends the other side back to review (unreviewed, treatment normal), so it is never left out of the totals unnoticed.
- **Other currencies**: only SGD bank accounts are added up. Rows of another-currency account are listed but count 0, and its balance is shown on its own line in its own currency, marked as not included in the combined balance. Investment rows carry `currency`; SGD and USD totals include only rows in that currency.
- List totals: `outCents` is the Spent part and `inCents` the Money in part of the filtered rows. File, skip and undo in review accept `?importId=`.
- **Skip (user's decision)**: skipping a card files that one transaction under "Miscellaneous" (`misc_out` for money out, `misc_in` for money in; two categories, which replace the two "Other"s of the prompt: there is no "Other" category), treatment normal, filed_by user, reason "You skipped this, so it went to Miscellaneous". It teaches nothing: no teaching filing, no rule, other cards of the merchant are not filed, and the merchant is asked about next time without Miscellaneous pre-selected. Undo brings the card back. Refiling it later works like any other edit and then teaches. Closing the pop-up is not skipping: those cards stay unreviewed.
- PATCH without `scope` teaches, like filing a card. `once` teaches nothing; `always` sets a rule.
- **Own transfers are marked automatically (user's decision; replaces "let me confirm")**: after every save, a money-out and a money-in row with the same amount, in two different SGD bank accounts of the user, at most 3 days apart, are both filed as `own_transfer` and paired (status confirmed), filed_by auto, with a reason such as "Same amount left DBS on 3 Nov and reached OCBC on 4 Nov". They count neither as spending nor as income, and get no review card. This is the one exception to "a person is never auto-filed"; it teaches nothing.
  - Only when it is certain which two rows belong together: each row has exactly one possible partner. Otherwise the rows stay in review with own transfer pre-selected, and `transferSuggestions` lists them.
  - Never for card, NETS, ATM, GIRO, interest, rebate, fee or Tiger rows, PayNow to a business (UEN or QR), rows the user has filed, or a pair the user has dismissed.
  - It also runs when the second bank's statement arrives in a later upload.
  - The summary lists these pairs on their own, each with "Not a transfer", which sends both rows to review and remembers the answer.
- An unreviewed row always has treatment `normal`. Setting a category or treatment on it by PATCH or bulk edit files it, as the user. Changing only its note, tags or person does not.
- PATCH replaces lists as a whole: `tags`, `splits`, `paybackLinks`.
- `PUT /api/merchants/:id/rules/:direction` on a person is refused with 400 and a clear message.
- `suggestedTicker` when no ticker was traded that day: the one traded most recently before it, or null when there is none.
- `cleanMerchant` for a row added by hand gets `{ rawText: merchantName, bankType: "" }`. Merchant keys are opaque. Pass `decide` only knowledge for the row's direction.
- Default categories and their order are those in the prompt, with "Miscellaneous" in place of "Other" in both lists (user's decision): 14 spending and 4 money-in categories.

## 6. Who owns what

See `.claude/agents/`. Pages: `/` dashboard, `/transactions`, `/investments`, `/merchants`, `/categories`, `/imports` (past uploads, preview, summary, undo), `/backup`.

**Upload and review are not pages in the navigation (user's decision).** Upload is a button and a drop area that work on every page. The app detects OCBC, DBS or Tiger by itself and never asks for the type. After saving, the review cards pop up one by one over the current page. Closing the pop-up keeps the progress; a "Finish N cards" link anywhere opens it again. The summary follows the last card. When the uploaded files leave nothing to answer (a Tiger statement, or all filed by themselves), the summary shows straight away and older waiting cards stay behind "Finish N cards". A file whose checks pass needs one confirmation at most; a failed check shows the preview at the bad row.

**Bank description on the review card (user's decision).** Show `rawText` exactly as the statement prints it: every line, same order, same line breaks, same capitals, nothing cleaned, shortened or hidden behind a click. It must be easy to notice, because it helps the user remember the purchase. Show it the same way in the transaction details.

**New category from the review card.** The user prefers adding a category over using a catch-all, so the card has a "New category" choice (name, colour already picked, Enter) that creates it with `POST /api/categories` and selects it for this card.

**No text about what the app does not do (user's decision).** Do not show "A record of what you did. No live prices or market values." or any similar line on any screen.

**Controls (user's decision).** No native `<select>` or browser suggestion lists anywhere in the app: use the design system's dropdown, month picker and autocomplete.

**Approved design (user, 2026-12-31):** `design/options/b3-workbench.html`, font Figtree, colour strength Soft. Two corrections to it: no empty gap between the first view and the tabs, and each account balance shows its date.

**Card counts (one number everywhere).** "Cards to review" on upload (`toReview`), "Finish N cards" and "1 of N" all count the answers the user must give, not the rows waiting: `ReviewQueue.left`, `done` and `total`. A merchant that files its other rows after one answer counts once; a person or an always-ask merchant counts once per row.

**Tiger summaries** use `ImportSummary.brokerAdded` (rows really added).

**First month.** The dashboard opens on the first tab that has something to show, not on an empty "Months" tab.

**"Always, and fix past ones"** changes only category and treatment (with reason) on the other rows. Date, amount, account, person, note, tags and payment type are never touched. The number offered comes from `GET /api/transactions/:id/past`.

**Undo in review** reaches back only to answers of the current review round: it is empty right after a new upload, never touches a row changed anywhere else since it was answered, and never gets stuck on an entry it cannot undo.

**People** are never filed automatically, whatever the stored merchant says: a row the cleaner reads as a person (PayNow or transfer to a name) is always asked, also when a shop or a hand-added or renamed merchant has the same name. Only the user marking that merchant as a business on the Merchants page (`kind_locked`) changes this.

**Correcting rows before saving.** On the preview of an unsaved upload every row can be edited (date, text, direction, amount, balance), added and removed, and the figures from the statement can be corrected, for banks and for Tiger. The checks rerun after each change and point at the failing row.

**Account numbers in bank text.** The bank text is shown exactly as printed (user's decision), so a number the bank prints inside a description stays there, only in the local database.

**OCBC rows booked just outside the month** (interest for 31 Jan booked 01 Feb; a purchase of 31 May valued 02 Jun) take the value date as their date when only that one is inside the statement period, so months match the statements. No warning is shown for them.

**"Later" on a review card (user's decision).** Next to "Skip to Miscellaneous" there is "Later" (key `L`, which no category may use). It files nothing and teaches nothing: the transaction stays unreviewed, and the next card comes up. Cards set aside do not come back by themselves in the same round. When only those are left, the summary shows with "3 cards left for later" and a "Do them now" button. "Finish N cards" counts them and opens them again, also after a reload. Back returns to a card just set aside, and undo (`U`) takes a "Later" back like any other step. Setting aside one card does not set aside the merchant's other rows. In "1 of N" the bar moves on, and N does not change.

**Lists behind a number** show what each row adds to that number (`countedCents`). When that differs from the bank amount (splits, paybacks), the bank amount follows in small text: "75.00 of 100.00". The rows then add up to the number clicked.

**Paybacks are a visible choice (user's feedback).** On a card for money in, "Paid me back" (key `B`) stands with the categories, first for a person and last for a business, not behind "More". It is never pre-selected: the app does not decide this. Choosing it shows recent expenses around the payback's date, later ones included, with search, and "I'll link it later", which saves it as an unlinked payback. Everywhere else the word stays "Payback".
