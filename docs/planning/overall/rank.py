import pandas as pd, numpy as np
rng=np.random.default_rng(7)
d=pd.read_csv('rows.csv')
for c in ['ai','is_goalie','dnf']: d[c]=d[c].astype(str).isin(['t','True','true'])
d['pg']=np.where(d.position=='defenseMen','D',np.where(d.position=='center','C','W'))
s=d[(d.game_mode=='6s')&(~d.is_goalie)&(~d.dnf)&(d.result!='DNF')&(d.toi>=3000)].copy()
k=3600/s.toi
s['gs']=(4*s.goals+3.25*s.assists+.55*s.tk+.45*s.ic+.45*s.bs+.4*s.pd-.45*s.gv-.3*s.pim+.12*s.shots+.2*s.pm+.08*s.hits+.08*(s.fw-s.fl))*k
s['ea']=(s.ro+s.rd+s.rt)/3
for c,n in (('goals','g'),('assists','a'),('pc','pcr'),('gv','gvr'),('tk','tkr'),('ic','icr'),('bs','bsr'),('shots','shr')): s[n]=s[c]*k
s['ptr']=s.g+s.a; s['ppct']=s.pc/s.pa.clip(lower=1)
ref=s[s.side=='opp'].groupby('pg')
for c in ['gs','ea','ptr','ro','rd','rt','pcr','gvr','tkr','icr','bsr','ppct','shr']:
    s['z_'+c]=(s[c]-s.pg.map(ref[c].mean()))/s.pg.map(ref[c].std())
s['R1']=s.z_gs; s['R2']=s.z_ea; s['R3']=s.z_ptr
s['R4']=.35*s.z_ro+.30*s.z_rd+.10*s.z_rt+.15*s.z_pcr-.10*s.z_gvr
nm={'1':'Erb','2':'Silky','3':'Stick','5':'Joey','6':'camrazz','7':'?7','8':'Samich','11':'Homie'}
u=s[(s.side=='us')&(s.slug=='nhl27')].copy(); u['pid']=u.pid.astype(str)
gp=u.groupby('pid').size(); keep=gp[gp>=20].index; u=u[u.pid.isin(keep)]
print(gp[keep].to_dict())
lab=dict(R1='current game score',R2='EA average',R3='points only',R4='test blend')
for r,n in lab.items():
    m=u.groupby('pid')[r].mean().sort_values(ascending=False); ids=list(m.index)
    B=[]; arr={p:u[u.pid==p][r].values for p in ids}
    for _ in range(3000): B.append([rng.choice(arr[p],len(arr[p])).mean() for p in ids])
    B=np.array(B); rk=(-B).argsort(1).argsort(1)+1
    print(n,' | '.join(f"{nm.get(p,p)} {m[p]:+.2f} (1st {np.mean(rk[:,i]==1):.0%}, rank {int(np.percentile(rk[:,i],5))}-{int(np.percentile(rk[:,i],95))})" for i,p in enumerate(ids)))
# order by position group for the blend
t=u.groupby(['pid','pg']).R4.agg(['size','mean']); t=t[t['size']>=10].reset_index(); t['pid']=t.pid.map(lambda p:nm.get(p,p)); print(t.pivot(index='pid',columns='pg',values='mean').round(2).to_string())
