#!/usr/bin/env python3
"""Generator for SHANTAZ ERP Item Master Nickname Import/Export test fixtures.

Reproducible: fixed seed. Run:  python3 make_fixtures.py
Writes every fixture next to this script. Needs pandas, openpyxl, xlwt (for .xls).
"""
import csv
import os
import random
import re

from openpyxl import Workbook
from openpyxl.styles import Font

SEED = 20270101
OUT = os.path.dirname(os.path.abspath(__file__))
FONT = Font(name="Arial")
BOLD = Font(name="Arial", bold=True)


def norm(s):
    """Identity key: lowercase, trim, '-' '_' '.' -> space, collapse spaces."""
    if s is None:
        return ""
    s = str(s).lower()
    s = re.sub(r"[-_.]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


# ---------------------------------------------------------------- name pool
def build_pool():
    P = []  # (name, category, unit)

    def add(name, cat, unit):
        P.append((name, cat, unit))

    # Fasteners
    for mat in ["SS", "MS", "GI", "HT"]:
        for typ in ["Hex Bolt", "Allen Bolt", "Chakri bolt", "Carriage Bolt", "Stud"]:
            for m in ["M5", "M6", "M8", "M10", "M12", "M16", "M20", "M24"]:
                for ln in [10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 60, 75, 80, 100, 120, 150]:
                    add(f"{mat} {typ} {m}x{ln}", "Fasteners", "Nos")
    for mat in ["SS", "MS", "GI", "HT"]:
        if mat in ("GI", "HT"):
            for typ in ["Hex Nut", "Plain Washer"]:
                for m in ["M5", "M6", "M8", "M10", "M12", "M16", "M20", "M24"]:
                    add(f"{mat} {typ} {m}", "Fasteners", "Nos")
            continue
        for typ in ["Hex Nut", "Nylock Nut", "Plain Washer", "Spring Washer"]:
            for m in ["M5", "M6", "M8", "M10", "M12", "M16", "M20", "M24"]:
                add(f"{mat} {typ} {m}", "Fasteners", "Nos")
        for typ in ["CSK Screw", "Pan Head Screw", "Grub Screw"]:
            for m in ["M3", "M4", "M5", "M6", "M8", "M10"]:
                for ln in [6, 8, 10, 12, 16, 20, 25, 30]:
                    add(f"{mat} {typ} {m}x{ln}", "Fasteners", "Nos")
    # Bearings
    series = [str(x) for x in list(range(6000, 6011)) + list(range(6200, 6213)) + list(range(6300, 6311))]
    series += [f"UCP{x}" for x in range(204, 211)] + [f"UCF{x}" for x in range(204, 211)]
    for s in series:
        for suf in ["ZZ", "2RS", "Open"]:
            for br in ["SKF", "FAG", "NBC", "Koyo", "NTN"]:
                add(f"Bearing {s} {suf} {br}", "Bearings", "Nos")
    # Motors
    for hp in ["0.25", "0.5", "1", "1.5", "2", "3", "5", "7.5", "10", "15"]:
        for br in ["Crompton", "Kirloskar", "Havells", "ABB", "Siemens", "Bharat Bijlee"]:
            for pole in ["2P", "4P"]:
                for mnt in ["Foot", "Flange"]:
                    add(f"Motor {hp}HP {br} {pole} {mnt}", "Motors", "Nos")
    for hp in ["0.5", "1", "2"]:
        for br in ["Crompton", "Havells"]:
            add(f"Pankha motor {hp}HP {br}", "Motors", "Nos")
    # Sensors
    for typ in ["Proximity Sensor", "Photo Sensor", "Level Sensor", "Capacitive Sensor"]:
        for br in ["Autonics", "Omron", "Pepperl", "Selec"]:
            for sz in ["M8", "M12", "M18", "M30"]:
                for out in ["NPN", "PNP"]:
                    add(f"{typ} {sz} {out} {br}", "Sensors", "Nos")
    for typ in ["RTD PT100", "Thermocouple K Type", "Thermocouple J Type"]:
        for ln in [50, 100, 150, 200, 300]:
            for dia in ["6mm", "8mm"]:
                add(f"{typ} {ln}mm {dia}", "Sensors", "Nos")
    # Belts
    for sec in ["A", "B", "C"]:
        for ln in range(24, 101):
            add(f"V Belt {sec}-{ln}", "Belts", "Nos")
    for pitch in ["5M", "8M"]:
        for ln in range(300, 1500, 25):
            add(f"Timing Belt HTD {ln}-{pitch}", "Belts", "Nos")
    for w in [25, 50, 75, 100]:
        add(f"Conveyor Patti belt {w}mm PVC", "Belts", "Mtr")
    # Gaskets / seals
    sizes_in = ['1/2"', '3/4"', '1"', '1.5"', '2"', '2.5"', '3"', '4"']
    for typ in ["Silicone Gasket", "Teflon Gasket", "Rubber Gasket", "TC Gasket", "Dhakkan gasket"]:
        for s in sizes_in:
            add(f"{typ} {s}", "Gaskets", "Nos")
    for i in range(20, 85, 5):
        for od_off in [12, 15, 20]:
            for w in [7, 8, 10]:
                add(f"Oil Seal {i}x{i + od_off}x{w}", "Gaskets", "Nos")
    for i in range(10, 110, 5):
        for cs in ["2.5", "3", "3.5"]:
            add(f"O Ring {i}x{cs} Viton", "Gaskets", "Nos")
    # SS pipes & fittings
    for typ in ["SS 304 Pipe", "SS 316 Pipe", "SS Bend 90", "SS Tee", "SS Reducer", "SS Elbow"]:
        for s in ['1/2"', '3/4"', '1"', '1.25"', '1.5"', '2"', '2.5"', '3"', '4"']:
            for sch in ["Sch 10", "Sch 40"]:
                add(f"{typ} {s} {sch}", "SS Pipes", "Mtr" if "Pipe" in typ else "Nos")
    for s in sizes_in:
        add(f"TC Clamp {s}", "SS Pipes", "Nos")
        add(f"Nali pipe PVC {s}", "SS Pipes", "Mtr")
    # Temperature controllers
    for m in ["APS 200", "APS 300", "Selec TC303", "Multispan UTC", "Omron E5CC"]:
        for sz in ["96x96", "48x48", "72x72"]:
            for out in ["Relay", "SSR"]:
                add(f"Temp Controller {m} {sz} {out}", "Electrical", "Nos")
    # Contactors, MCBs, relays
    for br in ["L&T", "Schneider", "Siemens", "ABB"]:
        for a in ["9A", "12A", "18A", "25A", "32A", "40A", "50A", "65A"]:
            for coil in ["230V", "415V", "24V DC"]:
                add(f"Contactor {br} {a} {coil}", "Electrical", "Nos")
    for br in ["Havells", "L&T", "Legrand", "Schneider"]:
        for pole in ["SP", "DP", "TP", "FP"]:
            for a in [6, 10, 16, 20, 25, 32, 40, 63]:
                add(f"MCB {a}A {pole} {br}", "Electrical", "Nos")
    for a in ["0.5-1A", "1-1.6A", "1.6-2.5A", "2.5-4A", "4-6A", "6-10A", "9-14A", "13-18A"]:
        for br in ["L&T", "Schneider", "Siemens"]:
            add(f"Overload Relay {a} {br}", "Electrical", "Nos")
    # Wires & cables
    for kind in ["Wire", "Cable"]:
        for sq in ["0.75", "1", "1.5", "2.5", "4", "6", "10", "16", "25"]:
            for core in ["1C", "2C", "3C", "4C"]:
                for br in ["Polycab", "Finolex", "Havells", "KEI"]:
                    add(f"{kind} {sq} sq mm {core} {br}", "Wires", "Mtr")
    for sq in ["0.75", "1", "1.5", "2.5"]:
        for col in ["Red", "Black", "Blue", "Yellow", "Green"]:
            add(f"Panel wire {sq} sqmm {col}", "Wires", "Roll")
    # Shop-floor (Gujarati-transliterated) names
    for d in ["1mm", "1.5mm", "2mm", "2.5mm", "3mm"]:
        for od in [10, 12, 16, 20, 25, 30, 40, 50]:
            add(f"Kamani Spring {d} wire OD {od}", "Springs", "Nos")
    for dia in [3, 4, 5, 6, 8, 10, 12, 14, 16, 18]:
        for g in ["A1", "A2", "B1", "B2"]:
            add(f"Pulley {dia} inch {g}", "Power Transmission", "Nos")
    for mesh in [20, 40, 60, 80, 100]:
        for s in ['1"', '1.5"', '2"', '2.5"', '3"']:
            add(f"Jali Filter {mesh} mesh {s}", "Filters", "Nos")
    for bore in [16, 20, 25, 32, 40, 50, 63, 80]:
        for st in [25, 50, 75, 100, 125, 150, 200, 250]:
            add(f"Pneumatic Cylinder {bore}x{st}", "Pneumatics", "Nos")
    for typ in ["Push Fitting Straight", "Push Fitting Elbow", "Push Fitting Tee"]:
        for t in [4, 6, 8, 10, 12]:
            for th in ["1/8", "1/4", "3/8", "1/2"]:
                add(f"{typ} {t}mm x {th}", "Pneumatics", "Nos")
    for typ in ["Solenoid Valve 5/2", "Solenoid Valve 3/2", "Solenoid Valve 2/2"]:
        for th in ["1/8", "1/4", "3/8", "1/2"]:
            for v in ["24V DC", "230V AC"]:
                add(f"{typ} {th} {v}", "Pneumatics", "Nos")
    for sz in ["L-070", "L-075", "L-090", "L-095", "L-100", "L-110"]:
        add(f"Love joy coupling {sz}", "Power Transmission", "Set")
        add(f"Coupling spider {sz}", "Power Transmission", "Nos")
    for pitch in ['3/8"', '1/2"', '5/8"', '3/4"']:
        for teeth in [11, 13, 15, 17, 19, 21, 25, 30]:
            add(f"Chain sprocket {pitch} {teeth}T", "Power Transmission", "Nos")
        add(f"Roller chain {pitch} simplex", "Power Transmission", "Mtr")
    for k in [4, 5, 6, 8, 10, 12]:
        add(f"Chabi key {k}x{k}", "Power Transmission", "Nos")
    return P


# ------------------------------------------------------------------ helpers
def style_ws(ws, header_row=1):
    for row in ws.iter_rows():
        for c in row:
            c.font = BOLD if c.row == header_row else FONT
    for col in "ABCDE":
        ws.column_dimensions[col].width = 40 if col in "AB" else 18


def write_xlsx(path, sheet, header, rows, pre_rows=None):
    wb = Workbook()
    ws = wb.active
    ws.title = sheet
    for r in pre_rows or []:
        ws.append(r)
    ws.append(header)
    for r in rows:
        ws.append(list(r))
    style_ws(ws, header_row=len(pre_rows or []) + 1)
    if pre_rows:
        ws["A1"].font = Font(name="Arial", bold=True, size=14)
    wb.save(path)


def stock_for(rng, unit):
    if unit in ("Mtr",):
        return rng.choice([round(rng.uniform(1, 500), 1), rng.randint(5, 900)])
    if unit == "Roll":
        return rng.randint(0, 40)
    r = rng.random()
    if r < 0.08:
        return 0
    if r < 0.75:
        return rng.randint(1, 60)
    return rng.randint(61, 2500)


def main():
    rng = random.Random(SEED)
    pool = build_pool()
    seen = set()
    uniq = []
    for item in pool:
        k = norm(item[0])
        assert k not in seen, f"pool collision: {item[0]}"
        seen.add(k)
        uniq.append(item)
    rng.shuffle(uniq)
    assert len(uniq) >= 5600, len(uniq)
    start = uniq[:5000]
    spare = uniq[5000:]  # never in start_5000 -> guaranteed NEW nicknames
    start_keys = {norm(n) for n, _, _ in start}

    # ---- 1-3 start_5000 (150 = 3% empty stock cells, exact)
    empty_idx = set(rng.sample(range(5000), 150))
    start_rows = []
    start_stock = {}  # norm key -> stock (None = empty)
    meta = {}  # norm key -> (name, cat, unit)
    for i, (name, cat, unit) in enumerate(start):
        st = None if i in empty_idx else stock_for(rng, unit)
        start_rows.append((name, st))
        start_stock[norm(name)] = st
        meta[norm(name)] = (name, cat, unit)

    hdr = ["Nick Name", "Stock Qty"]
    write_xlsx(os.path.join(OUT, "start_5000.xlsx"), "Stock", hdr, start_rows)
    with open(os.path.join(OUT, "start_5000.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(hdr)
        for n, s in start_rows:
            w.writerow([n, "" if s is None else s])
    write_xlsx(
        os.path.join(OUT, "start_5000_headeroffset.xlsx"), "Stock", hdr, start_rows,
        pre_rows=[["Shantaz Technofoods - Store Stock List"], ["Date: 01-01-2027"], []],
    )

    # ---- 4 legacy .xls (first 50 rows of start_5000)
    try:
        import xlwt
        wb = xlwt.Workbook(encoding="utf-8")
        ws = wb.add_sheet("Stock")
        for c, h in enumerate(hdr):
            ws.write(0, c, h)
        for r, (n, s) in enumerate(start_rows[:50], start=1):
            ws.write(r, 0, n)
            if s is not None:
                ws.write(r, 1, s)
        wb.save(os.path.join(OUT, "start_small_legacy.xls"))
    except ImportError:
        print("xlwt not available: start_small_legacy.xls skipped")

    # ---- 5 errors_mix.xlsx (200 rows, ERP holds start_5000)
    sp = iter(spare)
    rows = []  # (nickname, stock, expected, reason)

    def new_name():
        return next(sp)[0]

    for _ in range(5):  # exact duplicates -> every occurrence errors
        n = new_name()
        rows.append((n, rng.randint(1, 50), "Error", "Duplicate nickname in file (exact)"))
        rows.append((n, rng.randint(1, 50), "Error", "Duplicate nickname in file (exact)"))
    norm_pairs = [
        ("SS Bolt 10", "ss  bolt-10"),
        ("Motor 1HP Crompton", "MOTOR 1HP  crompton"),
        ("Chakri bolt M8", "chakri_bolt m8"),
        ("APS 200 Controller", "aps-200 controller"),
        ("Wire 2.5 sqmm Red", "wire 2 5 sqmm red"),
    ]
    for a, b in norm_pairs:
        rows.append((a, rng.randint(1, 50), "Error", f"Duplicate by normalized key with '{b}'"))
        rows.append((b, rng.randint(1, 50), "Error", f"Duplicate by normalized key with '{a}'"))
    bad = [
        ("10 pcs", "Error", "Stock not a number ('10 pcs')"),
        ("abc", "Error", "Stock not a number ('abc')"),
        (-5, "Error", "Stock negative (-5)"),
        (None, "New", "Empty stock on new item -> stock 0"),
        (" 12 ", "New", "' 12 ' trimmed -> 12"),
        ("1,200", "New", "parse 1200 (thousand separator)"),
    ]
    for val, exp, why in bad:
        rows.append((new_name(), val, exp, why))
    for nick, val in [(None, 5), ("   ", 8), ("", 3)]:
        rows.append((nick, val, "Error", "Nickname empty"))
    similar = [
        ("SS Bolt 10 Kadi", "SS Bolt 100 Kadi"),
        ("Bearing 6204 Kadi", "Bearing 6205 Kadi"),
        ("Contactor 9A Dhabba", "Contactor 9A Dhabbo"),
    ]
    for a, b in similar:
        rows.append((a, rng.randint(1, 50), "New", f"Similar to '{b}' but NOT a duplicate"))
        rows.append((b, rng.randint(1, 50), "New", f"Similar to '{a}' but NOT a duplicate"))
    for _ in range(130):
        n, _, unit = next(sp)
        rows.append((n, stock_for(rng, unit), "New", "Clean new nickname"))
    existing_keys = sorted(start_keys)
    rng.shuffle(existing_keys)
    with_stock = [k for k in existing_keys if start_stock[k] is not None]
    upd_keys, same_keys = with_stock[:25], with_stock[25:35]
    for k in upd_keys:
        old = start_stock[k]
        new = old + rng.randint(1, 40)
        rows.append((meta[k][0], new, "Update", f"Existing; stock {old} -> {new}"))
    for k in same_keys:
        rows.append((meta[k][0], start_stock[k], "Unchanged", "Existing; same stock"))
    assert len(rows) == 200, len(rows)
    # special names must not collide with start_5000 / each other
    special = [x for p in norm_pairs + similar for x in p]
    for s in special:
        assert norm(s) not in start_keys, s
    rng.shuffle(rows)
    write_xlsx(os.path.join(OUT, "errors_mix.xlsx"), "Stock", hdr, [(n, s) for n, s, _, _ in rows])
    with open(os.path.join(OUT, "errors_mix_expected.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["Excel Row", "Nick Name", "Stock Qty (raw)", "Expected", "Reason"])
        for i, (n, s, e, why) in enumerate(rows, start=2):
            w.writerow([i, "" if n is None else n, "" if s is None else s, e, why])

    # ---- 6 minstock_update_200.xlsx (212 rows)
    used = set(upd_keys + same_keys)
    pool_keys = [k for k in existing_keys if k not in used]
    ms_keys = pool_keys[:200]
    blank_keys = pool_keys[200:210]
    ms_rows = []
    for i, k in enumerate(ms_keys):
        name = meta[k][0]
        if i < 10:  # spacing/case variants: must MATCH the existing item (Update, not New)
            name = "  " + name.upper().replace(" ", "  ") + " " if i % 2 == 0 else name.lower().replace(" ", "-", 1)
        ms_rows.append((name, rng.choice([2, 5, 10, 10, 20, 25, 50, 100])))
    for k in blank_keys:
        ms_rows.append((meta[k][0], None))
    new_ms = [next(sp)[0], next(sp)[0]]
    for n in new_ms:
        ms_rows.append((n, 10))
    rng.shuffle(ms_rows)
    write_xlsx(os.path.join(OUT, "minstock_update_200.xlsx"), "Min Stock",
               ["Nick Name", "Minimum Stock"], ms_rows)

    # ---- 7 multi_column_update.xlsx (100 rows, 95 update + 5 all-blank)
    mc_keys = pool_keys[210:310]
    racks = [f"Rack {c}-{n}" for c in "ABCDEF" for n in range(1, 9)] + [f"Store 2 / Bin {n}" for n in range(1, 30)]
    mc_rows = []
    for i, k in enumerate(mc_keys):
        name, cat, unit = meta[k]
        if i < 5:
            mc_rows.append((None, name, None, None, None))
            continue
        vals = [rng.choice([1, 2, 5, 10, 20, 50]), unit, rng.choice(racks), cat]
        for j in range(4):  # ~10% individual blank cells (must not change)
            if rng.random() < 0.10:
                vals[j] = None
        if all(v is None for v in vals):
            vals[3] = cat
        mc_rows.append((vals[0], name, vals[1], vals[2], vals[3]))
    rng.shuffle(mc_rows)
    write_xlsx(os.path.join(OUT, "multi_column_update.xlsx"), "Items",
               ["min stk", "NICKNAME", "Unit ", "Location/Rack", "Category"], mc_rows)
    print("pool", len(uniq), "spare", len(spare), "done")


if __name__ == "__main__":
    main()
