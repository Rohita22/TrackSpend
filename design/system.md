# Design system

The approved look is `design/options/b3-workbench.html` (open it with a double-click; "Mockup controls" at the bottom starts an upload). Where this file and the mockup differ, this file wins.

- Tokens: `src/app/globals.css`. Components: `src/components/ui` (import from `@/components/ui`). Chart styles: `src/components/charts/theme.ts`.
- Character: calm, light and quiet. Space separates things, not boxes. One teal accent. Colour is for categories and for the one thing to do next.

## 1. Tokens

**Colours** (Tailwind names, the only ones that exist)

| Use | Names |
|---|---|
| Surfaces | `canvas` page, `surface` fields and dialogs, `raised` open lists, `rail` side menu, `sunken` skeletons and unavailable buttons |
| Text | `ink`, `muted` (second line, labels, axes) |
| Lines | `hairline` between rows, `line` buttons and open lists, `field` inputs and totals, `control` checkbox and switch |
| Action | `accent` with `on-accent`; `accent-ink` for links; `selected`; `hover`; `hover-raised` inside open lists |
| State | `warn`, `ok`. Always with words or a sign |
| Other | `paper`, `paper-line` (BankSlip only), `money-out`, `money-in`, `money-invested`, `unreviewed`, `ghost`, `tip`, `tip-ink` |

Category colours come from `categoryColor(category.color)`, never from a class.

**Theme.** It follows the system until the user picks one. Root layout: `<html lang="en" suppressHydrationWarning>`, `<script dangerouslySetInnerHTML={{ __html: themeScript }} />` in `<head>`, `<Toaster />` at the end of `<body>`. The switch uses `useTheme()`. Do not write `dark:` variants; the tokens already change.

**Type.** Figtree for everything, `font-mono` only in BankSlip. Numbers are tabular everywhere.

| Class | Size | Use |
|---|---|---|
| `text-figure font-semibold tracking-figure` | 33px | the three headline numbers; `text-stat` (23px) below 768px, 27px from 768 to 1279 |
| `text-title font-semibold tracking-tight` | 24px | page title, month, merchant and amount on the card |
| `text-stat font-semibold` | 23px | investment figures |
| `text-dialog` | 21px | dialog titles |
| `text-body` | 15px | everything else; `font-semibold` for section headings, `font-medium` for amounts |
| `text-small` | 13.5px | second lines, change lines, notes |
| `text-caption` | 12px | axes, key hints |

**Space.** Steps of 4px. Inside a row 10 to 14px, between rows 0 (rows have 7px above and below), heading to content 12px, between sections 44px, between two columns 64px (36px below 1280).
**Corners.** `rounded-md` controls, `rounded-lg` open lists, `rounded-xl` dialogs. **Shadow.** Only on things that float: `shadow-pop`, `shadow-dialog`.
**Motion.** 0.12 to 0.26s, on opening and on moving between cards: `motion-safe:animate-card-next`, `-card-back`. Hover: colours change in 0.15s, a row's icon grows a little, a press gives a little. In charts the mark under the pointer stays and the others step back; bars grow and lines draw once when they appear. Nothing moves with reduced motion.
**Widths.** Phone below `md` (768), middle, wide from `xl` (1280). Check 400, 1024 and 1440.

## 2. Components

`className` is for outside layout only (margin, width, grid). Do not restyle with it.

| Component | Use it for | Main props |
|---|---|---|
| `Button` | `primary`: one per view, the next step. `secondary`: other actions. `danger`: only inside a confirmation. `quiet`: less common actions. `link`: inside text and "Show all" | `variant, icon, kbd, busy, notReady` |
| `IconButton` | A sign everybody knows: close, previous, next, remove | `icon, label` |
| `Icon` | Arrows, tick, cross, plus. Never typed as text | `name, size, label` |
| `Tabs`, `TabPanel` | One chart or table out of several | `id, label, tabs, value, onChange` |
| `Segmented` | 2 to 4 short choices: Month, Range, Year | `label, options, value, onChange` |
| `Dropdown` | One out of a known list. Give category options a 24px `CategoryIcon` | `label, options, value, onChange, look, enterOpens` |
| `Combobox` | One name with suggestions: person | `label, suggestions, value, onChange, onSearch, allowAdd` |
| `MultiCombobox` | Several names: tags | the same, `value` is a list |
| `MonthPicker` | The dashboard month (`look="title"`) or a form (`look="field"`, `arrows={false}`) | `value, onChange, min, max` |
| `DateField` | One date. Two with "to" between them for a range | `label, value, onChange, min, max` |
| `TextField`, `SearchField`, `Field` | Text; `Field` puts a label on any other control (`htmlFor` = its `id`) | `label, value, onChange, kbd, error` |
| `AmountField` | Money. Whole cents or null | `label, value, onChange, allowNegative` |
| `Checkbox`, `Switch` | Choosing rows, agreeing; a setting that works at once | `checked, onChange, label, hideLabel` |
| `Dialog` | `small` question, `medium` form and upload, `large` review and summary | `open, onClose, title, size, quietTitle, footer, escapeLeavesField` |
| `SidePanel` | Transactions behind a number (`dock` on the dashboard), one transaction | `open, onClose, title, subtitle, dock` |
| `Table`, `THead`, `TBody`, `Th`, `Tr`, `Td` | Investment records, statement rows | `num, sort, onSort, total, bad, selected` |
| `Amount` | Every amount. `direction` in lists | `cents, direction, currency, arrow` |
| `CategoryIcon`, `CategoryChip` | Icon alone; icon with name | `category, treatment, size` |
| `CategoryButton`, `ColorSwatches` | Review card; new or edited category | `category, kbd, selected`; `colors, value, onChange` |
| `BankSlip` | `rawText`, unchanged | `text` |
| `BankBadge` | Upload lines and past uploads, next to the bank's name | `bank, missing, size` |
| `Progress`, `Skeleton`, `EmptyState`, `ErrorState` | Section 7 | |
| `toast(text, { action })` | A result with nothing left to do. Inside a dialog, write it in the dialog | |
| `Kbd` | A key, after the label it belongs to | |
| `TooltipCard` | Every chart tooltip | `title, rows` |

Helpers: `formatMoney`, `formatDate`, `formatMonth`, `categoryColor`, `nextCategoryColor`, `categoryKeys`, `categoryInitials`, `useHotkeys`, `useTheme`, `useMediaQuery`.

**Keys.** Use `useHotkeys({ ... }, { within, enterInFields })`. It stays quiet while the user types, while a list is open and when another dialog is in front. Do not add your own `keydown` listeners.

**Categories.** Ids 1 to 18 are seeded and have a drawing, kept when the user renames or recolours them. A new category shows two letters. Its colour is already picked with `nextCategoryColor(categories)`; the choices are `NEW_CATEGORY_SLOTS`. A user's own `#rrggbb` is made readable by `categoryColor`. Never show a category colour without its icon or name.

## 3. Frame

**Wide and middle.** Side menu 212px (190px middle) on `rail`, full height, sticky. Top to bottom: "Trackspend"; `primary` Upload; Dashboard, Transactions, Investments; then in `muted` and smaller Merchants, Categories, Past uploads, Backup; Accounts; "Finish N cards" when cards wait; the theme switch at the bottom. The current page has `selected` behind it and `aria-current="page"`.

**Accounts** (on Dashboard and Transactions only): "Both" (or "All" with three or more) with the combined balance, then each account with its balance. **Each account shows the date of its balance below its name,** such as "30 Sep 2026", always. The chosen account is `accent-ink`. An account in another currency goes last, in its own currency, with "Not in the total".

**Phone.** The menu becomes a top bar: name, Menu, Upload. Menu opens the pages in two columns. The accounts sit in one row below the bar.

**Content.** At most 1180px wide with 44px at the sides (28px middle, 16px phone), 26px above. The page never scrolls sideways; tables and the tab row scroll inside themselves.

A PDF can be dropped on any page. While a file is held over the window, open the upload dialog with its drop area marked.

## 4. Screens

**Dashboard**
1. Row: `MonthPicker` left, `Segmented` right. Range shows two `DateField`s, Year a `Dropdown`.
2. If a statement is missing: one `warn` line, "DBS has no statement for April 2026." with the link "Upload it". If cards wait, the side menu says so; on the phone it stands here.
3. Three numbers in equal columns (stacked on the phone: label left, number right). Each: sign in a pale circle and label, `text-figure`, one line such as an arrow and "S$97.91 more than August". The whole block is one button.
4. Two columns (one below 768): **Spending** and **Running total**. A category row is icon, name, a 4px bar in the category colour, amount. The largest 6, then "Show all 11". "Not reviewed yet" comes last. Investment stands below a hairline, without a bar.
5. Tabs **directly below, 44px after the taller column. No empty gap, no minimum height.** Months (with a `Dropdown` for total or a category), In and out, Money flow, Every day, Merchants, Accounts and payment, Auto-filing.
6. One `text-small` line when it applies: "Not counted: Moved between your accounts: S$2,600.00. Passed through you: S$420.00." Money paid back but not linked yet is named here too.

Clicking a number, row or mark opens `SidePanel dock` with the title ("Food & Drinks, September 2026"), count and total, for a category also its share, the change and its last months as small bars, then the transactions. Closed at first. The filter is the same as in the link to Transactions.

**Transactions.** Title, period. A row of `SearchField`, category `Dropdown`, "More filters" (person, tag, treatment, amount, dates), and as links "Export CSV" and "Add by hand". Then one line, "84 transactions, S$1,369.61 spent and S$3,664.29 in". Rows: icon, merchant with the category below, date, account, amount with sign. Below 768 date and account move into the second line. Sorting is a `Dropdown` in the filter row. "Select" shows a checkbox per row and a bar at the bottom: "3 selected", Category, Tags, Treatment, Clear. A row opens its details in a `SidePanel`.

**Transaction details.** Merchant, "11 Oct 2026, OCBC, NETS QR", `BankSlip`, amount, category `Dropdown`, the reason, purchase date if different, original currency, person, note, tags, split parts, paybacks. After a change of category ask in place: "Use Groceries for" with "Just this one", "Always from now on", "Always, and fix 6 older". For a person only "Just this one".

**Investments.** Title; four figures (Total deposited, SGD cash left, Total fees paid, Total dividends) in four columns, two on the phone, then "Show all 7". Ticker table with totals first. Chart tabs with the unit below them. Table tabs: Trades, Deposits, Rebates, Currency conversions, Dividends, with the unit left and "Add a trade" (and so on) right. A deposit without a match: `warn` "No match" and "Choose". A rebate with a suggestion: "Maybe NIMB" and "Choose". SGD and USD never share a figure, column or axis.

**Merchants.** Search. Rows: icon, name, second line "Food & Drinks, 24 times", then the `Switch` "Always ask me". A person shows "Always asked", a system row "Automatic". A row opens a `SidePanel`: name, kind, the names the bank uses, one rule for money out and one for money in with its explanation, delete rule, "Merge with".

**Categories.** Two groups, Spending and Money in, in columns of at least 210px: 28px icon, name, count. "Add a category" top right. A category opens a `Dialog small`: name, `ColorSwatches`, "Merge with", Archive. Fixed ones (`systemKey`) can be renamed and recoloured only. Archived ones sit under "Show archived".

**Past uploads.** One row per month: month, `BankBadge`s (dashed when missing), "97 transactions, 69% filed by the app", and one action: "Finish", "Upload DBS" or "Undo". Undo is a `Dialog small` that lists the manual work that would be lost, then `danger` "Undo this upload".

**Backup.** `secondary` "Export everything" and "Back up now". Rows: date and time, why it was made, size, "Restore". Restore asks first and says that the present data is backed up before.

## 5. Upload, review and summary

All in one `Dialog` over the present page. It changes from step to step without closing.

**1. Drop** (`medium`, "Upload statements"). A dashed area: three `BankBadge size={46}`, "Drop your PDFs here", "or click to choose them". Never ask which bank it is.

**2. Files** ("Reading your statements", then "All recognised"). One line per statement: badge, bank, "Account 0417", month, "97 transactions", then a tick (`Icon label="Checks passed"`). A press on the line shows the sum: "13,960.10 − 1,369.61 + 3,664.29 = 16,254.78" and the file name. Footer: "30 cards to review", `primary` "Save 3 statements" with focus on it, so Enter goes on.
- *A check failed:* "One row needs a look". The line says "Row 24" in `warn`. Below it one sentence that names the row and the difference, and the rows around it in a `Table` with `bad`; the wrong amount is an `AmountField`. It checks while the user types and then says "Fixed. All 97 rows add up now." "Save anyway" (`link`) asks for a short reason first.
- *Picture PDF, wrong file, seen before:* say it on that line, with the next step. The others can still be saved.

**3. Review** (`large`, `quietTitle` "12 of 31", `escapeLeavesField`). `Progress` below the title. From 1024px two columns, 300px and the rest.
- Left: merchant, amount with sign, "11 Oct, OCBC", `BankSlip`, the reason in `text-small`. The slip is never folded, cut or cleaned.
- Right: `CategoryButton`s in 3 columns (2 on the phone), "New category" last. Money in shows the income categories. The suggested one is already chosen; for a skipped merchant none is.
- For money in, "Paid me back" (B) stands with the categories: first for a person, last for a business, never pre-selected.
- Below: "Add details" and "More", both closed. The keys show beside each option once opened. Once filled: "Details: <name>".
- Footer: Back, "Skip to Miscellaneous", Undo at the left; `primary` "Save and next", on the last card "Save and finish". `notReady` until there is a category; a press then says "Pick a category first."

| Key | Does |
|---|---|
| 1 to 9, 0, C, I, F, X | Food & Drinks, Groceries, Transport, Shopping, Personal Care, Entertainment, Subscriptions & Phone, Driving Lessons, Gifts, Family & Friends, Cash, Investment, Fees, Miscellaneous. Money in: 1 to 4. New ones: `categoryKeys` |
| Enter | Save and next, also from a field |
| Left arrow | Back |
| K | Skip: goes to Miscellaneous |
| L | Later: stays unreviewed, comes back with "Finish N cards" |
| U | Undo the last card |
| A | New category |
| W, N, T | With or for, note, tags (opens the details) |
| P, M | Pass-through, own transfer |
| B | Payback, money in only |
| S | Split, money out only |
| Esc | First an open list, then the field, then the dialog |

- *New category* replaces the choices: icon with two letters, name (focused), swatches, "Create and select" (Enter), Cancel (Esc).
- *Split:* a row per part with `Dropdown` and `AmountField`, "Add a part", and "S$2.10 left to place" or a tick with "Adds up exactly".
- *Payback:* a search field and recent expenses; a press links one. "S$4.00 not linked yet" or a tick with "Fully linked".
- *Pass-through, own transfer:* no category needed; one line says that it counts as neither spending nor income.
- Split and payback replace the category choices while they are on.
- Closing keeps the progress: `toast("Saved. 14 cards left, continue any time.")`.

**4. Summary** (`large`, "All done, October is sorted"). "67 of 97 transactions filed themselves (69.1%)." Then, only if there are any:
1. "You skipped 2": a category `Dropdown` and "Open card" per row.
2. "Moved between your accounts": "S$2,400.00 from DBS to OCBC, 26 Oct" and "Not a transfer". Uncertain pairs follow with "Yes, a transfer" and "Not a transfer".
3. "Filed by the app": icon, merchant, date and reason, amount, category `Dropdown`; a change asks as in the details.

Footer: "Undo last card" with U, `primary` "See October".

## 6. Charts

Recharts for lines and bars, own SVG for the calendar and money flow. Spread the objects from `theme.ts`; set no colours or sizes in a chart. Movement only through the classes in `globals.css` (`fade-bars`, `fade-parts`, `lift-days`, `grow-up`, `draw`), never Recharts' own. Tooltip always `TooltipCard` with exact amounts; axes use `wholeAmount`. Every mark opens its transactions and can be reached with the keyboard. Each chart has an `aria-label`. At most two colours, except where colours are categories, tickers or payment types.

| Chart | Form | Styles |
|---|---|---|
| Running total | Area for this month, dotted line for the month before, legend above | `area`, `compareLine`, `dayTicks`, `HEIGHT.wide`; phone `HEIGHT.phone` |
| Months | Bars, the newest coloured, the rest grey; amounts on top, below 600px only on the newest. A month without a statement has "*" and a note | `bar`, `monthBar`, `barLabel`, `HEIGHT.normal` |
| In and out | Two bars per month: in on the left, out (spent and invested) on the right. Legend with arrows | `pairedBar`, `chart.moneyIn`, `chart.moneyOut` |
| Money flow | Income, total, categories, Investment, "Kept in the bank" or "Taken from balance". Every end shows its name and value; on the phone the value goes under the name | `flow`, `chart.kept`, `HEIGHT.flow` |
| Every day | One month as a calendar: day, amount, icon of the largest category. Below it one square per day for all months | `calendar`, `heatLevel`, `heatColor` |
| Merchants | Rows like the category rows, with the number of times | category colour |
| Accounts, payment types | One divided bar with a list below: colour, name, amount, share | `seriesColor`, `paymentColor` |
| Auto-filing | Bars from 0 to 100% | as Months |
| Invested over time | Area in steps, USD | `area` with `type="stepAfter"` |
| Split by ticker | Divided bar with list | `seriesColor(ticker, allTickers)`, tickers in order of the first trade |
| Deposits per month | Bars, SGD | `bar` |
| Fees and rebates | Two bars per month, USD, fees left | `pairedBar`, `--series-1`, `--series-2` |
| Exchange rate | Line with a dot per conversion. The axis does not start at 0, and the unit line says where it starts | `dottedLine` |

One month of data: `EmptyState compact` in the chart's height, "One month so far. The trend starts with your second statement." Merchants, categories, accounts and the calendar work with one month.

## 7. Empty, loading and error

- **First run:** the dashboard is one `EmptyState`, "Drop your first statement", with Upload. The other pages say what will be there and offer Upload.
- **Nothing found:** "Nothing matches. Try another word or month." with "Clear filters".
- **Loading:** nothing for 150ms, then `Skeleton`s in the final sizes inside a parent with `aria-busy`. When a filter changes keep the old numbers until the new ones are there. The review card never waits: show the next card at once and save behind it.
- **Error:** `ErrorState` in the place of the part that failed, with "Try again". The rest of the page keeps working. If saving a card fails, go back to that card with everything the user entered and say so in the dialog.

## 8. Words

- Short, plain, to "you". Sentence case. No exclamation marks, no emoji.
- Say what there is and what to do. **Never write what the app does not do, how it works inside or how it was designed.**
- Buttons name the result: "Save 3 statements", not "OK". The same action has the same name everywhere.
- Say "filed by the app", "card", "upload", "moved between your accounts". Not "import", "auto-categorised", "sync", "entity".
- Reasons come from the server; show them as they are.
- Dates: "3 Nov 2026", "3 Nov" where the year is clear, "November 2026". Amounts: `formatMoney`, with S$ or US$ wherever an amount stands alone.
- The catch-all is "Miscellaneous". There is no "Other".

## 9. Do and do not

| Do | Do not |
|---|---|
| One `primary` button per view | Two coloured buttons side by side |
| Space and hairlines between groups | Boxes, cards and shadows around parts of a page |
| Sign, arrow or word with every colour | Red and green for out and in |
| Extra fields behind "Add details" and "More" | Everything at once |
| `Dropdown`, `MonthPicker`, `DateField`, `Combobox` | `<select>`, `<datalist>`, `type="date"`, `type="month"` |
| Tokens and the sizes in section 1 | Hex colours, `text-[14px]`, new shadows |
| Tables scroll in their own box | A page that scrolls sideways |
| The bank's text in full | Shortened, cleaned or hidden bank text |
