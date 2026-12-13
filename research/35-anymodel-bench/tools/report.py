import json, statistics as st, subprocess, sys, collections
rows=[json.loads(l) for f in sys.argv[1].split(',') for l in open(f) if l.strip()]
judg={}
for f in sys.argv[2].split(','):
  for l in open(f):
    j=json.loads(l)
    for it in (j['items'] or []): judg[(j['model'],it['test'])]=it
plans=json.loads(subprocess.check_output(['npx','tsx','/tmp/claude-0/s/565463438027/scratchpad/bench/plancheck.mts','/tmp/claude-0/s/565463438027/scratchpad/bench/'+sys.argv[1].split(',')[0]],text=True,cwd='/home/user/Naparnik-Site-ADHD').strip().splitlines()[-1])
models=json.load(open('models.json'))['data']; coef={m['id']:m['billing']['coefficient']['output'] for m in models if m['billing']['unit']=='token'}
by=collections.defaultdict(list)
for r in rows: by[r['model']].append(r)
def pct(a,p):
  a=sorted(a); 
  return a[min(len(a)-1,int(round(p*(len(a)-1))))] if a else None
out=[]
for m,rs in by.items():
  if any(r.get('skipped') for r in rs): out.append(dict(model=m,skip=rs[0]['skipped'],coef=coef.get(m))); continue
  n=len(rs)
  err=[r for r in rs if r.get('error')]
  to=sum(1 for r in err if 'timeout' in r['error']); r429=sum(1 for r in err if r.get('status')==429 or '429' in r['error'][:40] or 'rate' in r['error'].lower() or 'pool' in r['error'].lower())
  empty=[r for r in rs if not r.get('error') and not (r.get('text') or '').strip() and not r.get('tools')]
  ok=[r for r in rs if not r.get('error') and ((r.get('text') or '').strip() or r.get('tools'))]
  tt=[r['ttft']/1000 for r in ok if r.get('ttft') is not None]; tot=[r['total']/1000 for r in ok]
  r1=[r for r in rs if r['round']=='r1']
  J=[judg.get((m,r['test'])) for r in r1]; J=[j for j in J if j]
  chatq=[j['q'] for j in J if not j['test'].startswith('brk')]; brkq=[j['q'] for j in J if j['test'].startswith('brk')]
  hall=sum(1 for j in J if j.get('h')==1)
  acc={t:(judg.get((m,t)) or {}).get('a') for t in ['name','brown','fake','recall']}
  pv=[v for k,v in plans.items() if k.split('|')[1]==m and k.split('|')[0]=='r1']
  cost=[ (r['usage'].get('total_tokens') or 0)*coef.get(m,0) for r in ok if r.get('usage')]
  think=sum(1 for r in rs if r.get('reasoningLen',0)>0)
  out.append(dict(model=m,coef=coef.get(m),n=n,ok=len(ok),empty=len(empty),err=len(err),timeout=to,r429=r429,
    ttft50=pct(tt,.5),ttft90=pct(tt,.9),tot50=pct(tot,.5),tot90=pct(tot,.9),chatq=st.mean(chatq) if chatq else None,brkq=st.mean(brkq) if brkq else None,
    hall=hall,acc=acc,plans=f"{sum(1 for v in pv if v>=3)}/{len(pv)}",cost=round(st.mean(cost)) if cost else None,think=think,judged=len(J),
    errs=collections.Counter((r.get('error') or '')[:70] for r in err).most_common(2)))
json.dump(out,open('summary.json','w'),ensure_ascii=False,indent=1)
print(len(out))
