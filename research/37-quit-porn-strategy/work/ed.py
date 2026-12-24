import os
B='/home/user/Naparnik-Site-ADHD/research/37-quit-porn-strategy/'
class F:
    def __init__(s,n): s.n=B+n; s.t=open(s.n).read(); s.bad=0
    def r(s,a,b,k=1):
        if s.t.count(a)!=k: print('!!',s.t.count(a),a[:70]); s.bad+=1; return
        s.t=s.t.replace(a,b)
    def save(s): open(s.n,'w').write(s.t); print(os.path.basename(s.n),'bad',s.bad)
