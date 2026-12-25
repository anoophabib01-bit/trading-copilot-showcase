# Cut a block out of a file and append it, with a header, to tradingview-orders/snippets/<name>.
# usage: python snip.py <file> <start-anchor> <end-anchor-inclusive> <snippet-name> <title> [replacement]
import io, sys
f, a, b, name, title = sys.argv[1:6]
rep = sys.argv[6] if len(sys.argv) > 6 else ''
s = io.open(f, encoding='utf-8', newline='').read()
i = s.find(a); assert i >= 0 and s.count(a) == 1, ('start anchor', s.count(a))
j = s.find(b, i); assert j >= 0, 'end anchor'
j += len(b)
block = s[i:j]
out = 'tradingview-orders/snippets/' + name
with io.open(out, 'a', encoding='utf-8', newline='') as o:
    o.write('\n// ===== ' + title + ' (from ' + f + ') =====\n' + block + '\n')
io.open(f, 'w', encoding='utf-8', newline='').write(s[:i] + rep + s[j:])
print('cut', block.count('\n') + 1, 'lines ->', out)
