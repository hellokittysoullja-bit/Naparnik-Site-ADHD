# w/*.txt (номер из todo.json: шаги) → plans/deals-freq.txt
import json,glob,re,sys
B='/tmp/claude-0/s/612750372483/scratchpad/b/odd/'
todo=json.load(open(B+'todo.json'))
seen={}; out=[]; bad=0
for f in sorted(glob.glob(B+'w/*.txt')):
    for n,l in enumerate(open(f,encoding='utf8'),1):
        l=l.strip()
        if not l or l.startswith('#'): continue
        m=re.match(r'^([\d,]+): (.+)$',l)
        if not m: print('??',f[-6:],n,l[:60]); bad+=1; continue
        for i in m[1].split(','):
            i=int(i)
            if i in seen: print('два раза',i,todo[i],seen[i],f[-6:]); bad+=1; continue
            seen[i]=f[-6:]; out.append((i,f'= {todo[i]}: {m[2]}'))
            for s in m[2].split(';'):
                s=s.strip()
                if not re.search(r' \d+$',s): print('нет минут',i,todo[i],s); bad+=1
                if len(s)>96: print('длинно',i,todo[i],len(s),s); bad+=1
out.sort()
open('research/27-breakdown/live-01-01/plans/deals-freq.txt','w',encoding='utf8').write(
 '# Частые дела из настоящих фраз людей, планы написаны руками (01.01).\n# Формат — как в deals.txt: = Название: шаг минуты; шаг минуты\n\n'+'\n'.join(x for _,x in out)+'\n')
print('написано',len(out),'плохо',bad)
miss=[i for i in range(0,max(seen)+1) if i not in seen]
print('пропущены',[(i,todo[i]) for i in miss][:40])
