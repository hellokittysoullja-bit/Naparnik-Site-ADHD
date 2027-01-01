# дописать в deals.txt строки из stdin и убрать те же дела из deals-rows/deals-top/прежних строк deals.txt
import re,sys,glob
L='/tmp/claude-0/s/612750372483/scratchpad/wt/tb/research/27-breakdown/live-01-01/plans/'
key=lambda t: re.sub(r'\s+',' ',re.sub(r'[^а-яa-z0-9 ]',' ',t.lower().replace('ё','е'))).strip()
new=[l.rstrip('\n') for l in sys.stdin if l.strip()]
T={}
for l in new:
    m=re.match(r'=\s*([^:|]+?)\s*(\|[^:]*)?:\s*(.*)$',l)
    if m: 
        k=key(m.group(1)); assert k not in T,('дважды',m.group(1)); T[k]=l
n=0
for f in glob.glob(L+'deals*.txt'):
    out=[]
    for l in open(f,encoding='utf-8').read().split('\n'):
        m=re.match(r'=\s*([^:|]+?)\s*(\|[^:]*)?:\s*(.*)$',l)
        if m and key(m.group(1)) in T:
            n+=1
            # синонимы прежней строки не терять
            syn=(m.group(2) or '').strip('| ').strip()
            if syn:
                k=key(m.group(1)); nl=T[k]; mm=re.match(r'=\s*([^:|]+?)\s*(\|[^:]*)?:\s*(.*)$',nl)
                old=[s.strip() for s in syn.split(',') if s.strip()]; cur=[s.strip() for s in (mm.group(2) or '').strip('| ').split(',') if s.strip()]
                T[k]='= '+mm.group(1)+' | '+', '.join(cur+[s for s in old if s not in cur])+': '+mm.group(3)
            continue
        out.append(l)
    open(f,'w',encoding='utf-8').write('\n'.join(out))
p=L+'deals.txt'; s=open(p,encoding='utf-8').read().rstrip('\n')
body=[]
for l in new:
    m=re.match(r'=\s*([^:|]+?)\s*(\|[^:]*)?:\s*(.*)$',l)
    body.append(T[key(m.group(1))] if m else l)
open(p,'w',encoding='utf-8').write(s+'\n'+'\n'.join(body)+'\n')
print('записано',len(T),'заменено прежних',n)
