# Position correction test, see README. Reads parts.json (part scores of our counted lines: title, pid, mid, t, pos, o, d, p) and names.csv.
import json,csv,numpy as np,itertools
from collections import defaultdict,Counter
rows=json.load(open('parts.json')); nm={r['player_id']:(r['gamertag'],r['member']) for r in csv.DictReader(open('names.csv'))}
rows=[r for r in rows if nm[r['pid']][1] in('t','true')]
c=Counter((r['title'],r['pid']) for r in rows); rows=[r for r in rows if c[(r['title'],r['pid'])]>=20]
rows.sort(key=lambda r:r['t'])
n=-1;last=-1e18
for r in rows:
    if r['t']-last>4*3600: n+=1
    last=r['t']; r['night']=n
for k in c:
    g=[r for r in rows if (r['title'],r['pid'])==k]
    for i,r in enumerate(g): r['half']=int(i>=len(g)/2)
P='CWD'; MIX={'C':(.4,.3,.3),'W':(.45,.25,.3),'D':(.25,.45,.3)}
for r in rows: r['y']=np.array([r['o'],r['d'],r['p']]); r['m']=float(np.dot(MIX[r['pos']],r['y']))
print(len(rows),'lines',n+1,'nights',Counter(r['pos'] for r in rows))
def fit(rs,half=False,y=None):
    key=(lambda r:(r['title'],r['pid'],r['half'])) if half else (lambda r:(r['title'],r['pid']))
    pl={k:i for i,k in enumerate(sorted({key(r) for r in rs}))}; ni={k:i for i,k in enumerate(sorted({r['night'] for r in rs}))}
    A=len(pl);B=len(ni);X=np.zeros((len(rs),3+A+B))
    for i,r in enumerate(rs): X[i,P.index(r['pos'])]=1;X[i,3+pl[key(r)]]=1;X[i,3+A+ni[r['night']]]=1
    Y=np.array([r['y'] if y is None else [r['m']] for r in rs])
    XX=X.T@X;XY=X.T@Y;res=[]
    for j in range(Y.shape[1]):
        s2=1.0
        for _ in range(4):
            L=np.full(X.shape[1],1e-6);L[:3]=s2/0.04
            b=np.linalg.solve(XX+np.diag(L),XY[:,j]);e=Y[:,j]-X@b;s2=e@e/(len(rs)-A-B-1)
        res.append(b[:3])
    res=np.array(res).T  # pos x part
    w=np.array([sum(r['pos']==p for r in rs) for p in P],float);w/=w.sum()
    return res-(w@res)
def corr(rs,off): return [dict(r,m=float(np.dot(MIX[r['pos']],r['y']-off[P.index(r['pos'])]))) for r in rs]
off=fit(rows); print('correction per part (Overall points, C W D):\n',np.round(25*off,1))
mixoff=lambda o:np.array([np.dot(MIX[p],o[i]) for i,p in enumerate(P)])
print('in the mixed value C W D',np.round(25*mixoff(off),1))
d=fit(rows,y='m')[:,0]; print('direct on mixed value',np.round(25*d,1))
# rule 1: leave one player out (over both titles)
def pairs(rs):
    out=[]
    for k in sorted({(r['title'],r['pid']) for r in rs}):
        g=defaultdict(list)
        for r in rs:
            if (r['title'],r['pid'])==k:g[r['pos']].append(r['m'])
        for a,b in itertools.combinations(P,2):
            if len(g[a])>=10 and len(g[b])>=10: out.append((k,a,b,np.mean(g[a])-np.mean(g[b]),np.var(g[a],ddof=1)/len(g[a])+np.var(g[b],ddof=1)/len(g[b])))
    return out
e0=e1=sw=0
for k,a,b,dd,v in pairs(rows):
    o=mixoff(fit([r for r in rows if r['pid']!=k[1]])); pr=o[P.index(a)]-o[P.index(b)]
    e0+=dd**2/v;e1+=(dd-pr)**2/v;sw+=1/v
    print(k[0],nm[k[1]][0],a,'-',b,'real',round(25*dd,1),'±',round(25*v**.5,1),'predicted',round(25*pr,1))
print('LOO error none',round(625*e0/sw,2),'with',round(625*e1/sw,2),'change %',round(100*(e1/e0-1),1))
for t in('nhl27','nhl26'):
    pass
# rule 2: bootstrap nights
rng=np.random.default_rng(20261219);by=defaultdict(list)
for r in rows:by[r['night']].append(r)
N=list(by);bs=[]
for _ in range(400):
    rs=[]
    for q,i in enumerate(rng.integers(0,len(N),len(N))): rs+=[dict(r,night=q) for r in by[N[i]]]
    o=mixoff(fit(rs));bs.append([o[0]-o[1],o[0]-o[2],o[2]-o[1]])
bs=np.array(bs);o=mixoff(off);est=[o[0]-o[1],o[0]-o[2],o[2]-o[1]]
for l,e,s in zip(('C-W','C-D','D-W'),est,bs.std(0,ddof=1)):print(l,round(25*e,1),'se',round(25*s,1),'ratio',round(e/s,2))
# rule 3
h=mixoff(fit(rows,half=True));print('halves C-W',round(25*(h[0]-h[1]),1),'C-D',round(25*(h[0]-h[2]),1))
for t in('nhl27','nhl26'):
    x=mixoff(fit([r for r in rows if r['title']==t]));print(t,'alone C-W',round(25*(x[0]-x[1]),1),'C-D',round(25*(x[0]-x[2]),1))
# ranking
for t in('nhl27','nhl26'):
    print(t)
    for lab,rs in(('before',rows),('after',corr(rows,off))):
        res=[]
        for pid in {r['pid'] for r in rs if r['title']==t}:
            g=defaultdict(list)
            for r in rs:
                if r['title']==t and r['pid']==pid:g[r['pos']].append(r['m'])
            nn=sum(map(len,g.values()));val=sum(len(v)*sum(v)/(len(v)+15) for v in g.values())/nn
            res.append((70+25*val,nm[pid][0],{p:(round(70+25*sum(v)/(len(v)+15),1),len(v)) for p,v in g.items() if len(v)>=10}))
        for x in sorted(res,reverse=True,key=lambda x:x[0]):print(' ',lab,round(x[0],1),x[1],x[2])
