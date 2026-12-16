"""
build_weinstein_costs.py - Golden Rule Plumbing & Contracting

Turns a Weinstein "Order History Detail" CSV export (year to date) into the cost catalog the Estimate
page prices from: one row per Weinstein product # with what we last paid, how often we order it and
how much of it we bought. Writes two files next to each other:

    weinstein_costs.gs    -> paste into the "HCP Estimate" Apps Script project (replaces the old copy)
    weinstein_costs.json  -> the same rows, for checking by hand or in other scripts

Usage:  py build_weinstein_costs.py "OrderHistoryDetail-....csv" [output folder]

Rules (TJ, Dec 2026):
  - Cost = the most recent price paid (extended price / quantity, so "per hundred" pricing comes out per piece).
  - "n" = how many separate order lines bought it this year. Between similar parts the Estimate page
    picks the one with the highest n: the part we actually use.
  - Returns (negative quantities) come off the quantity; a part that was fully returned is left out.
  - Comment lines (product # "C") are skipped; they carry notes and customer names, never parts.
  - Serial numbers the counter typed onto a description are stripped.
  - No tax and no markup in this file. The Estimate script adds both.
"""
import csv, json, re, sys, os, datetime, collections

def num(x):
    try: return float(str(x).replace(',', '').strip())
    except Exception: return None

def clean_row(r):
    """15 columns as exported. A description ending in an inch mark (20") breaks the export's quoting and
    glues Description, Comment, Your Part# and Quantity into one field: put them back."""
    if len(r) == 15: return r
    if len(r) in (12, 13, 14):
        for i, cell in enumerate(r):
            m = re.match(r'^(.*?)"(?:,"?){2,3}(-?[\d.,]+)"?$', cell)
            if m and i >= 7:
                fixed = r[:i] + [m.group(1) + '"', '', '', m.group(2)] + r[i + 1:]
                if len(fixed) == 15: return fixed
    return None

def load(path):
    out, skipped = [], collections.Counter()
    with open(path, newline='', encoding='cp1252', errors='replace') as f:
        rows = list(csv.reader(f))
    for r in rows[1:]:
        r = clean_row(r)
        if r is None: skipped['columns'] += 1; continue
        pn, desc = r[6].strip(), re.sub(r'\s+', ' ', re.sub(r'\s*Serial#:.*$', '', r[7], flags=re.I | re.S)).strip()
        if not re.fullmatch(r'\d+', pn): skipped['comment line'] += 1; continue
        qty, ext, price = num(r[10]), num(r[14]), num(r[12])
        try: day = datetime.datetime.strptime(r[1].strip(), '%m/%d/%Y').date()
        except Exception: skipped['date'] += 1; continue
        if qty is None or ext is None or qty == 0: skipped['no quantity'] += 1; continue
        out.append({'order': r[0].strip(), 'day': day, 'pn': pn, 'desc': desc, 'qty': qty,
                    'uom': (r[11] or 'ea').strip().lower() or 'ea', 'price': price, 'ext': ext})
    return out, skipped

def build(lines):
    by = collections.defaultdict(list)
    for l in lines: by[l['pn']].append(l)
    cat = []
    for pn, ls in by.items():
        buys = [l for l in ls if l['qty'] > 0 and l['ext'] > 0]
        net = sum(l['qty'] for l in ls)
        if not buys or net <= 0: continue
        buys.sort(key=lambda l: (l['day'], l['order']))
        last = buys[-1]
        cost = round(last['ext'] / last['qty'], 3)
        if cost <= 0: continue
        cat.append([pn, last['desc'][:170], cost, last['uom'], len(buys), round(net, 2), last['day'].strftime('%m/%d')])
    cat.sort(key=lambda r: (-r[4], r[1]))
    return cat

def main():
    if len(sys.argv) < 2: print(__doc__); sys.exit(1)
    src = sys.argv[1]; dest = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(src))
    lines, skipped = load(src)
    cat = build(lines)
    days = [l['day'] for l in lines]
    meta = {'from': min(days).isoformat(), 'to': max(days).isoformat(), 'parts': len(cat), 'order_lines': len(lines),
            'built': datetime.date.today().isoformat(), 'source': os.path.basename(src)}
    with open(os.path.join(dest, 'weinstein_costs.json'), 'w', encoding='utf-8') as f:
        json.dump({'meta': meta, 'rows': cat}, f, ensure_ascii=True, separators=(',', ':'))
    head = ('/**\n * weinstein_costs.gs - the cost foundation for the Estimate page. BUILT BY build_weinstein_costs.py: do not edit by hand.\n'
            ' * Source: Weinstein Order History Detail, %s to %s (%d parts from %d order lines), built %s.\n'
            ' * Row: [product #, description, cost each (dollars, what we last paid, no tax), unit, order lines this year, quantity bought, last bought MM/DD]\n'
            ' * The Estimate script adds sales tax and markup. Between similar parts it picks the one ordered most often.\n */\n'
            % (meta['from'], meta['to'], meta['parts'], meta['order_lines'], meta['built']))
    with open(os.path.join(dest, 'weinstein_costs.gs'), 'w', encoding='utf-8') as f:
        f.write(head + 'var WS_META_ = ' + json.dumps(meta, ensure_ascii=True) + ';\nvar WS_COSTS_ = [\n'
                + ',\n'.join(json.dumps(r, ensure_ascii=True, separators=(',', ':')) for r in cat) + '\n];\n')
    print('parts: %d   order lines used: %d   %s to %s' % (len(cat), len(lines), meta['from'], meta['to']))
    print('skipped:', dict(skipped))
    print('ordered once: %d   2 to 5 times: %d   6 or more: %d' % (sum(1 for r in cat if r[4] == 1), sum(1 for r in cat if 2 <= r[4] <= 5), sum(1 for r in cat if r[4] >= 6)))

if __name__ == '__main__': main()
