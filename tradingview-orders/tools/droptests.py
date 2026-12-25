# Remove named test(...) blocks from a test file; save them to tradingview-orders/app/test/<file>.removed.js
# usage: python droptests.py <test-file> "<name>" ["<name>" ...]
import io, re, sys, os
f=sys.argv[1]; names=sys.argv[2:]
s=io.open(f,encoding='utf-8',newline='').read()
parts=re.split(r'(?m)^(?=test\()', s); head, tests = parts[0], parts[1:]
keep=[]; gone=[]
for t in tests:
    first=t.split('\n',1)[0]
    if any(("('"+n+"'") in first or ('("'+n+'"') in first or ('(`'+n+'`') in first for n in names): gone.append(t)
    else: keep.append(t)
missing=[n for n in names if not any(n in g.split('\n',1)[0] for g in gone)]
assert not missing, ('not found', missing)
io.open(f,'w',encoding='utf-8',newline='').write(head+''.join(keep))
out=os.path.join(os.path.dirname(__file__),'app','test',os.path.basename(f)+'.removed.js')
with io.open(out,'a',encoding='utf-8',newline='') as o: o.write(''.join(gone))
sys.stdout.reconfigure(encoding='utf-8'); print(os.path.basename(f), 'dropped', len(gone), 'kept', len(keep))
