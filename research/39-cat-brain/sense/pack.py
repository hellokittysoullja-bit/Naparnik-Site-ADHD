"""Веса маленькой модели → lib/brain/sense-pack.ts. python pack.py <веса.pt> <куда.ts> [бит на число таблицы: 3]"""
import sys, torch, torch.nn.functional as F
ABC='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
ck=torch.load(sys.argv[1],map_location='cpu'); out=sys.argv[2]; bits=int(sys.argv[3]) if len(sys.argv)>3 else 3
st=ck['state']; V,D,ids=ck['V'],ck['D'],ck['ids']; CLIP={2:1.4,3:2.0}[bits]
def fnv(s):
    x=2166136261
    for c in s: x=((x^ord(c))*16777619)&0xffffffff
    return x
nums=lambda t,k=5: '['+','.join(f'{float(x):.{k}g}' for x in t)+']'
E=st['E.weight'][:-1]; s=E.std(0)*CLIP; top=2**bits-1
lv=torch.clamp(torch.round((torch.clamp(E/s,-1,1)*top+top)/2),0,top).long().flatten().tolist(); per=6//bits
while len(lv)%per: lv.append(0)
table=''.join(ABC[sum(lv[i+j]<<((per-1-j)*bits) for j in range(per))] for i in range(0,len(lv),per))
def six(w,scale): return ''.join(ABC[i] for i in torch.clamp(torch.round((torch.clamp(w/scale,-1,1)*63+63)/2),0,63).long().flatten().tolist())
g=st['g.weight'][:-1].squeeze(1); gs=float(g.abs().max().clamp(max=float(g.std())*5)); 
row=lambda w: torch.minimum(w.abs().max(1).values,w.std(1)*3.6).clamp(min=1e-6)
l1,l2=st['l1.weight'],st['l2.weight']; C=F.normalize(ck['C'],dim=1); cs=torch.minimum(C.abs().max(0).values,C.std(0)*3.4)
hid=[fnv(i)%1073741824 for i in ids]; assert len(set(hid))==len(hid)
b64=lambda n: ''.join(ABC[(n>>(6*k))&63] for k in (4,3,2,1,0))
lines=['// Создано research/39-cat-brain/sense/pack.py из обученных весов. Руками не править','export const SENSE = {',
 f'  v: {V}, d: {D}, h: {l1.shape[0]}, bits: {bits}, sharp: {float(ck["sc"]):.5g}, gateScale: {gs:.5g},',
 f"  ids: '{''.join(map(b64,hid))}',",f'  scale: {nums(s)},',f"  table: '{table}',",f"  gate: '{six(g,gs)}',",
 f"  l1: '{six(l1,row(l1)[:,None])}',",f'  l1Scale: {nums(row(l1))},',f"  l2: '{six(l2,row(l2)[:,None])}',",f'  l2Scale: {nums(row(l2))},',
 f"  b1: {nums(st['l1.bias'])},",f"  b2: {nums(st['l2.bias'])},",f"  cards: '{six(C,cs)}',",f'  cardScale: {nums(cs)},',f"  bias: {nums(ck['b'],4)},",'}']
open(out,'w',encoding='utf8').write('\n'.join(lines)+'\n')
import gzip; t='\n'.join(lines).encode(); print(f'{len(t)/1024:.0f} КБ, сжато {len(gzip.compress(t,9))/1024:.0f} КБ; карточек {len(ids)}')
