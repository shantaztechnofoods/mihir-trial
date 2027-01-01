# Item Master — Nickname Import/Export test fixtures

Made by `make_fixtures.py` (fixed seed `20270101`; run `python3 make_fixtures.py` to rebuild
the same files). `verify_fixtures.py` opens every file with pandas, runs its own copy of the
import rules below, and prints the counts in this README. Last run: every count matched.
Every workbook uses the Arial font, and every name is in English (no Devanagari).

## Rules the expected counts assume

* **Identity key = Nickname.** Normalize it: lowercase, trim, turn `-` `_` `.` into a space,
  collapse repeated spaces. (So `Wire 2.5 sqmm Red` and `wire 2 5 sqmm red` are the **same** key.)
* A nickname that is not in the ERP → **New** item. New item with empty stock → stock `0`; empty
  unit stays blank; no automatic item code.
* A nickname already in the ERP → **Update** if at least one non-empty cell differs from the stored
  value. An empty cell never changes the old value. If every cell is empty or equal → **Unchanged**.
* The key can match even when the raw text differs (case, spaces, `-`). That row updates the
  existing item; it is not a New item. The stored display nickname stays as it was.
* Stock and Minimum Stock must be numbers ≥ 0. Decimals are allowed. Text → Error. Negative → Error.
  `" 12 "` → trimmed to **12** (valid). `"1,200"` → **expected: parse 1200 (thousand separator)** (valid).
  `"10 pcs"` and `"abc"` → Error.
* An empty or whitespace-only nickname → **Error**.
* Duplicates inside one file (exact text, or the same normalized key with different raw text) →
  **every occurrence is an Error**. Nothing is imported for that key.
* Similar but different keys are **not** errors: `SS Bolt 10 Kadi` / `SS Bolt 100 Kadi`,
  `Bearing 6204 Kadi` / `Bearing 6205 Kadi` (edit distance 1), `Contactor 9A Dhabba` / `Contactor 9A Dhabbo`.
* Header matching is fuzzy: case-insensitive, trimmed (`"Unit "` = `Unit`, `NICKNAME` = `Nick Name`),
  and the columns can come in any order.

## Files

Row counts below exclude the header (and the title rows where a file has them).

| # | File | Sheet | Headers | Data rows |
|---|---|---|---|---|
| 1 | `start_5000.xlsx` | `Stock` | `Nick Name`, `Stock Qty` | 5000 |
| 2 | `start_5000.csv` | — (UTF-8, no BOM, comma-separated) | same | 5000 |
| 3 | `start_5000_headeroffset.xlsx` | `Stock` | same, **on row 4** | 5000 |
| 4 | `start_small_legacy.xls` | `Stock` (BIFF8 .xls, written by xlwt 1.3.0) | same | 50 |
| 5 | `errors_mix.xlsx` | `Stock` | `Nick Name`, `Stock Qty` | 200 |
| 6 | `minstock_update_200.xlsx` | `Min Stock` | `Nick Name`, `Minimum Stock` | 212 |
| 7 | `multi_column_update.xlsx` | `Items` | `min stk`, `NICKNAME`, `Unit `, `Location/Rack`, `Category` | 100 |
| — | `errors_mix_expected.csv` | expected result for every row of file 5 (Excel row no., raw values, expected result, reason) | | 200 |

## Expected preview counts

Files 1–4 assume **none of these nicknames are in the ERP yet**. Files 5–7 assume the ERP holds
**exactly the 5000 items from `start_5000.xlsx`**: stock as in that file, and Minimum Stock, Unit,
Location and Category all blank.

| File | New | Update | Errors | Unchanged | Total |
|---|---|---|---|---|---|
| start_5000.xlsx | 5000 | 0 | 0 | 0 | 5000 |
| start_5000.csv | 5000 | 0 | 0 | 0 | 5000 |
| start_5000_headeroffset.xlsx | 5000 | 0 | 0 | 0 | 5000 |
| start_small_legacy.xls | 50 | 0 | 0 | 0 | 50 |
| errors_mix.xlsx | 139 | 25 | 26 | 10 | 200 |
| minstock_update_200.xlsx | 2 | 200 | 0 | 10 | 212 |
| multi_column_update.xlsx | 0 | 95 | 0 | 5 | 100 |

### 1–3. `start_5000.*` — first import into an empty Item Master
* 5000 unique clean nicknames (no two share a normalized key). They cover bolts, nuts, screws,
  bearings, motors, sensors, RTDs and thermocouples, V and timing belts, gaskets, oil seals, O rings,
  SS pipes and fittings, APS 200 and other temperature controllers, contactors, MCBs, overload
  relays, wires in sq mm, springs, pulleys, pneumatics and couplings. Shop-floor names appear too
  (`Chakri bolt`, `Kamani Spring`, `Jali Filter`, `Dhakkan gasket`, `Nali pipe`, `Chabi key`,
  `Pankha motor`, `Conveyor Patti belt`).
* **150 empty Stock cells (3.0%)**: those items are created with stock 0. Some stocks are decimals
  (metre items, for example `12.5`). Some nicknames contain `"` (for example `SS Bend 90 1.5" Sch 10`);
  the CSV quotes those by the standard rules.
* File 3 holds the same data. Row 1 is `Shantaz Technofoods - Store Stock List`, row 2 is
  `Date: 01-01-2027`, row 3 is blank and row 4 is the header. The importer must find the header itself.
  If it takes row 1 as the header, the test fails.
* Files 1, 2 and 3 hold identical nicknames in the same order (checked by the verify script).

### 4. `start_small_legacy.xls`
The first 50 rows of `start_5000` in the old .xls format. 1 Stock cell is empty. Expected: 50 New.
If this is imported after file 1, all 50 rows are **Unchanged**, because the stock values are equal.

### 5. `errors_mix.xlsx` (200 rows; ERP = start_5000)
| Group | Rows | Expected |
|---|---|---|
| 5 exact duplicate nicknames, each twice | 10 | 10 Error |
| 5 normalized duplicate pairs | 10 | 10 Error |
| Bad or odd stock on new nicknames (`10 pcs`, `abc`, `-5`, empty, `" 12 "`, `1,200`) | 6 | 3 Error + 3 New |
| Empty nickname (blank cell, `"   "`, blank) | 3 | 3 Error |
| 3 similar-but-valid pairs | 6 | 6 New |
| Clean new nicknames | 130 | 130 New |
| Existing nicknames, stock changed (old + 1..40) | 25 | 25 Update |
| Existing nicknames, same stock | 10 | 10 Unchanged |
| **Total** | **200** | **139 New / 25 Update / 26 Errors / 10 Unchanged** |

Every special row (Excel row numbers; the header is row 1):

| Row | Nick Name | Stock (raw) | Expected | Reason |
|---|---|---|---|---|
| 10 | `MS Hex Bolt M8x12` | `10` | Error | Duplicate (exact), with row 138 |
| 138 | `MS Hex Bolt M8x12` | `35` | Error | Duplicate (exact), with row 10 |
| 19 | `Motor 0.5HP Havells 4P Foot` | `15` | Error | Duplicate (exact), with row 104 |
| 104 | `Motor 0.5HP Havells 4P Foot` | `30` | Error | Duplicate (exact), with row 19 |
| 51 | `SS Bend 90 1.5" Sch 10` | `18` | Error | Duplicate (exact), with row 72 |
| 72 | `SS Bend 90 1.5" Sch 10` | `26` | Error | Duplicate (exact), with row 51 |
| 96 | `Bearing 6004 2RS NTN` | `20` | Error | Duplicate (exact), with row 130 |
| 130 | `Bearing 6004 2RS NTN` | `49` | Error | Duplicate (exact), with row 96 |
| 171 | `V Belt B-51` | `16` | Error | Duplicate (exact), with row 184 (same stock too) |
| 184 | `V Belt B-51` | `16` | Error | Duplicate (exact), with row 171 |
| 95 | `SS Bolt 10` | `15` | Error | Normalized duplicate of row 44 |
| 44 | `ss  bolt-10` | `41` | Error | Normalized duplicate of row 95 |
| 81 | `Motor 1HP Crompton` | `20` | Error | Normalized duplicate of row 22 |
| 22 | `MOTOR 1HP  crompton` | `8` | Error | Normalized duplicate of row 81 |
| 192 | `Chakri bolt M8` | `42` | Error | Normalized duplicate of row 70 |
| 70 | `chakri_bolt m8` | `26` | Error | Normalized duplicate of row 192 |
| 174 | `APS 200 Controller` | `21` | Error | Normalized duplicate of row 165 |
| 165 | `aps-200 controller` | `34` | Error | Normalized duplicate of row 174 |
| 133 | `Wire 2.5 sqmm Red` | `7` | Error | Normalized duplicate of row 62 (`.` becomes a space) |
| 62 | `wire 2 5 sqmm red` | `1` | Error | Normalized duplicate of row 133 |
| 88 | `Bearing 6301 Open NTN` | `10 pcs` | Error | Stock is not a number |
| 161 | `Love joy coupling L-090` | `abc` | Error | Stock is not a number |
| 77 | `Bearing UCF208 2RS NTN` | `-5` (numeric) | Error | Stock is negative |
| 28 | `SS Allen Bolt M24x30` | *(empty)* | New | New item, stock 0 |
| 169 | `HT Allen Bolt M12x120` | `" 12 "` (text) | New | Trimmed to 12 |
| 107 | `MS Carriage Bolt M12x25` | `"1,200"` (text) | New | Parse 1200 (thousand separator) |
| 48 | *(empty cell)* | `5` | Error | Nickname is empty |
| 186 | `"   "` | `8` | Error | Nickname is only spaces |
| 197 | *(empty cell)* | `3` | Error | Nickname is empty |
| 112 / 201 | `SS Bolt 10 Kadi` / `SS Bolt 100 Kadi` | 32 / 27 | New, New | Similar, not a duplicate |
| 196 / 109 | `Bearing 6204 Kadi` / `Bearing 6205 Kadi` | 5 / 14 | New, New | Edit distance 1, not a duplicate |
| 27 / 46 | `Contactor 9A Dhabba` / `Contactor 9A Dhabbo` | 48 / 15 | New, New | Edit distance 1, not a duplicate |

The Update and Unchanged rows are listed in `errors_mix_expected.csv`, with old → new stock.
Note: `SS Bolt 10` (error) and `SS Bolt 10 Kadi` (new) have different keys, so they do not clash.

### 6. `minstock_update_200.xlsx` (212 rows; ERP = start_5000)
* **200 rows** give a Minimum Stock for an existing nickname → **200 Update** (Minimum Stock is blank in the ERP).
  10 of these 200 rows use a different spelling of the existing nickname and must still **match**
  (Update, not New, not Error): rows 2 `gi-allen bolt m16x120`, 7 `oil-seal 35x47x7`,
  27 `proximity-sensor m8 pnp pepperl`, 171 `level-sensor m18 npn omron`, 213 `v-belt c-38`
  (lowercase, first space turned into `-`), and 76, 81, 90, 118, 148 (UPPERCASE, doubled spaces,
  leading and trailing spaces, for example `  GI  HEX  BOLT  M6X25 `).
* **10 rows** name an existing nickname with an **empty** Minimum Stock → **10 Unchanged**; nothing may
  change (rows 48, 102, 131, 143, 153, 179, 191, 196, 197, 198).
* **2 rows** name nicknames that are **not** in start_5000 → **2 New**: row 6 `HT Carriage Bolt M6x16`
  and row 18 `Bearing UCF207 2RS FAG`, each with Minimum Stock 10. They are created with stock 0
  (no Stock column), a blank unit and no item code. The preview must show them as New so the user
  sees that they are about to create items.
* Stock is not in this file, so no item's stock may change.

### 7. `multi_column_update.xlsx` (100 rows; ERP = start_5000)
* Headers are in a different order with fuzzy names: `min stk` → Minimum Stock, `NICKNAME` → Nick Name,
  `Unit ` (trailing space) → Unit, `Location/Rack` → Location, `Category` → Category.
* All 100 nicknames exist, spelled exactly as in start_5000.
* **95 Update**: at least one of the four fields is filled. About 10% of the individual cells are
  empty on purpose, and the old value in those fields must stay (it is blank in the ERP).
  Units are Nos (80), Mtr (7) and Set (1); 12 Unit cells are empty. Racks look like `Rack C-4` or `Store 2 / Bin 17`.
* **5 Unchanged**: the nickname is present and all four fields are empty.
* Stock is not in this file, so no item's stock may change.

## Re-running
```
python3 make_fixtures.py     # rebuilds every file (CSV output is byte-identical on every run)
python3 verify_fixtures.py   # opens every file with pandas and prints the counts above
```
The .xlsx files carry a save timestamp, so their bytes differ between runs; their cell contents
are the same every time.
