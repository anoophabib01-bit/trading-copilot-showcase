# Line-based cut: from the line containing <start> to the first later line containing <end> (inclusive).
# Saves the block to tradingview-orders/snippets/<name> and puts <replacement> (may be empty) in its place.
# usage: python sniplines.py <file> <start> <end> <name> <title> [replacement-text]
import io, sys
f, a, b, name, title = sys.argv[1:6]
rep = sys.argv[6] if len(sys.argv) > 6 else None
raw = io.open(f, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in raw else '\n'
L = raw.split(nl)
hits = [i for i, l in enumerate(L) if a in l]
assert len(hits) == 1, ('start hits', len(hits), [h + 1 for h in hits][:5])
i = hits[0]
j = next(k for k in range(i, len(L)) if b in L[k])
block = L[i:j + 1]
with io.open('tradingview-orders/snippets/' + name, 'a', encoding='utf-8', newline='') as o:
    o.write('\n// ===== ' + title + ' (from ' + f + ', lines ' + str(i + 1) + '-' + str(j + 1) + ') =====\n' + '\n'.join(block) + '\n')
new = L[:i] + ([rep] if rep is not None and rep != '' else []) + L[j + 1:]
io.open(f, 'w', encoding='utf-8', newline='').write(nl.join(new))
print('cut lines', i + 1, '-', j + 1, '(' + str(j - i + 1) + ') ->', name)
