# Put back any top-level helper code that droptests.py swept up after a removed test, into the live test file,
# right where the removed test used to be (before the next test). Reports what it restored.
import io, re, os, sys
sys.stdout.reconfigure(encoding='utf-8')
B='tradingview-orders/app/test'
for f in sorted(os.listdir(B)):
    if not f.endswith('.removed.js'): continue
    live='app/test/'+f[:-len('.removed.js')]
    s=io.open(os.path.join(B,f),encoding='utf-8',newline='').read()
    chunks=[c for c in re.split(r'(?m)^(?=test\()', s) if c.strip()]
    new_backup=[]; tails=[]
    for c in chunks:
        m=re.search(r'(?m)^\}\);[ \t]*\r?\n', c)
        if m and c[m.end():].strip():
            tails.append(c[m.end():]); new_backup.append(c[:m.end()])
        else: new_backup.append(c)
    if not tails: continue
    t=io.open(live,encoding='utf-8',newline='').read()
    # append the helpers before the first test that comes after where they were; simplest safe place: right after the imports block,
    # i.e. before the first test( in the live file, so every later test sees them (function declarations hoist; consts need to precede use).
    i=t.find('\ntest(')
    t=t[:i+1]+''.join(tails)+t[i+1:]
    io.open(live,'w',encoding='utf-8',newline='').write(t)
    io.open(os.path.join(B,f),'w',encoding='utf-8',newline='').write(''.join(new_backup))
    print('restored helpers into', live, ':', sum(x.count('\n') for x in tails), 'lines')
