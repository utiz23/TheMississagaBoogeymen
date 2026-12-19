import pandas as pd, numpy as np
rng=np.random.default_rng(3)
d=pd.read_csv('rows.csv')
for c in ['ai','is_goalie','dnf']: d[c]=d[c].astype(str).isin(['t','True','true'])
d['pg']=np.where(d.position=='defenseMen','D',np.where(d.position=='center','C','W')); d['pid']=d.pid.astype(str)
MIN=1200
s=d[(d.game_mode=='6s')&(~d.is_goalie)&(~d.dnf)&(d.result!='DNF')&(d.toi>=MIN)&(~d.ai)].copy()
print('rows >=20min',s.groupby(['slug','side']).size().to_dict(),' vs full>=50min',s[s.toi>=3000].groupby(['slug','side']).size().to_dict())
k=3600/s.toi
for c in ['goals','assists','shots','tk','ic','bs','pc','pa','gv','poss','pim','hits']: s[c+'_r']=s[c]*k
s['ppct']=(s.pc+7)/(s.pa+10); s['gvp']=(s.gv+1.5)/((s.poss+50)/60)
ref=s[s.side=='opp'].groupby(['slug','pg'])
def z(c):
    key=list(zip(s.slug,s.pg)); m=ref[c].mean().to_dict(); sd=ref[c].std().to_dict()
    return ((s[c]-[m[q] for q in key])/[sd[q] for q in key]).clip(-3,3)
Z={c:z(c) for c in ['goals_r','assists_r','shots_r','ro','rd','rt','tk_r','ic_r','bs_r','pc_r','ppct','gv_r','gvp','poss_r','pim_r']}
off=.35*Z['ro']+.25*Z['goals_r']+.25*Z['assists_r']+.15*Z['shots_r']
de=.50*Z['rd']+.20*Z['tk_r']+.15*Z['ic_r']+.15*Z['bs_r']
po=.40*Z['pc_r']+.25*Z['ppct']-.35*Z['gvp']
key=list(zip(s.slug,s.pg))
for n,v in (('off',off),('def',de),('pos',po)):
    s['t']=v; r=s[s.side=='opp'].groupby(['slug','pg'])['t']; m=r.mean().to_dict(); sd=r.std().to_dict(); s[n]=(v-[m[q] for q in key])/[sd[q] for q in key]
print('part correlations\n',s[['off','def','pos']].corr().round(2).to_string())
MIX={'C':(.40,.30,.30),'W':(.45,.25,.30),'D':(.25,.45,.30)}
s['ovr']=sum(s[p]*s.pg.map(lambda q:MIX[q][i]) for i,p in enumerate(['off','def','pos']))
s['gd']=s.sf-s.sa
# link to winning: team mean diff
t=s.groupby(['mid','side'])[['off','def','pos','ovr']].agg(['mean','count']); n=t[('ovr','count')].unstack(); ok=n[(n.us>=4)&(n.opp>=4)].index
gd=s[s.side=='us'].drop_duplicates('mid').set_index('mid').gd
print('games',len(ok),'corr with goal difference',{p:round(np.corrcoef((t[(p,'mean')].unstack().us-t[(p,'mean')].unstack().opp).loc[ok],gd.loc[ok])[0,1],2) for p in ['off','def','pos','ovr']})
u=s[(s.side=='us')&(s.slug=='nhl27')]; gp=u.groupby('pid').size(); ids=gp[gp>=20].index; u=u[u.pid.isin(ids)].sort_values('t' if False else 'mid')
nm={'1':'Erb','2':'Silky','3':'Stick','5':'Joey','6':'camrazz','8':'Samich','11':'Homie'}
def icc(x,c):
    g=x.groupby('pid')[c]; n=g.count(); m=g.mean(); a=len(n); N=n.sum(); msb=(n*(m-x[c].mean())**2).sum()/(a-1); msw=((x[c]-x.pid.map(m))**2).sum()/(N-a); n0=(N-(n**2).sum()/N)/(a-1); vb=max((msb-msw)/n0,0); return vb/(vb+msw)
for c in ['off','def','pos','ovr']:
    i=icc(u,c); print(c,'icc',round(i,3),'games for .70:',round((.7/.3)*(1-i)/i) if i>0 else None,'n0 for shrink',round((1-i)/i) if i>0 else None)
N0=15
def ovr(x,c):
    g=x.groupby(['pid','pg'])[c].agg(['sum','size']); g['v']=g['sum']/(g['size']+N0); w=g['size']; return (g.v*w).groupby('pid').sum()/w.groupby('pid').sum()
tab=pd.DataFrame({c:ovr(u,c) for c in ['off','def','pos','ovr']}); tab=70+25*tab; tab['gp']=gp[ids]; tab.index=[nm[i] for i in tab.index]; print(tab.sort_values('ovr',ascending=False).round(0).to_string())
B=[]
groups={p:x for p,x in u.groupby('pid')}
for _ in range(1500):
    b=pd.concat([x.iloc[rng.integers(0,len(x),len(x))] for x in groups.values()]); B.append(ovr(b,'ovr'))
B=70+25*pd.concat(B,axis=1).T; B.columns=[nm[c] for c in B.columns]; o=tab.sort_values('ovr',ascending=False).index
print('90% range',{c:(round(B[c].quantile(.05)),round(B[c].quantile(.95))) for c in o}); print('chance row really above next',{f'{a}>{b}':round((B[a]>B[b]).mean(),2) for a,b in zip(o[:-1],o[1:])})
a=u.copy(); a['rk']=a.groupby('pid').cumcount(); h1=ovr(a[a.rk%2==0],'ovr'); h2=ovr(a[a.rk%2==1],'ovr'); print('odd/even rank corr',round(h1.corr(h2,method='spearman'),2)); 
a['half']=a.rk/a.pid.map(gp)<.5; h1=ovr(a[a.half],'ovr'); h2=ovr(a[~a.half],'ovr'); print('first/second half rank corr',round(h1.corr(h2,method='spearman'),2))

print('--- reference lines per title/position', s[s.side=='opp'].groupby(['slug','pg']).size().to_dict())
def run(x):
    r=70+25*ovr(x,'ovr'); return {nm[i]:round(v,1) for i,v in r.sort_values(ascending=False).items()}
print('all games',run(u))
x=u[~((u.pid=='5')&(u.mid.between(3413,3420)))]; print('Joey rows removed',len(u)-len(x),run(x))
y=u.copy(); y.loc[(y.pid=='5')&(y.mid.between(3413,3420)),'pid']='2'; print('moved to Silky',run(y))
s['old']=(4*s.goals+3.25*s.assists+.55*s.tk+.45*s.ic+.45*s.bs+.4*s.pd-.45*s.gv-.3*s.pim+.12*s.shots+.2*s.pm+.08*s.hits+.08*(s.fw-s.fl))+1.0*(s.gd>0)
r=s[s.side=='opp']; s['zo']=(s.old-r.old.mean())/r.old.std()
q=s[s.slug=='nhl27'].copy(); q['parts']=q.off*q.pg.map({'C':.5,'W':.5,'D':.35})+q['def']*q.pg.map({'C':.25,'W':.25,'D':.4})+.2*q.pos
sh=q.pg.value_counts(normalize=True)
big=(q.goals>=4)|(q.goals+q.assists>=6)
for w in (0,.2,.3,.4,.5,.6,.7,.8,1):
    q['n']=w*q.parts/q.parts.std()+(1-w)*q.zo/q.zo.std(); q['rk']=q.groupby('mid').n.rank(ascending=False,method='first'); f=q[q.rk==1].pg.value_counts(normalize=True); t=q[q.rk<=3].pg.value_counts(normalize=True)
    print(f'parts weight {w}: 1st stars D {f.get("D",0):.0%} C {f.get("C",0):.0%} W {f.get("W",0):.0%} | all 3 stars D {t["D"]:.0%} | big nights {big.sum()}, not a star {((q.rk>3)&big).sum()}')
print('share of lines',sh.round(2).to_dict())
