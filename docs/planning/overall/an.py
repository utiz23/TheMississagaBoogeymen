import pandas as pd, numpy as np
pd.set_option('display.width',200); pd.set_option('display.max_columns',40); pd.set_option('display.max_rows',200)
d=pd.read_csv('rows.csv')
for c in ['ai','is_goalie','dnf']: d[c]=d[c].astype(str).isin(['t','True','true'])
d['gs']=4*d.goals+3.25*d.assists+.55*d.tk+.45*d.ic+.45*d.bs+.4*d.pd-.45*d.gv-.3*d.pim+.12*d.shots+.2*d.pm+.08*d.hits+.08*(d.fw-d.fl)
d['ea']=(d.ro+d.rd+d.rt)/3
d['pg']=np.where(d.is_goalie,'G',np.where(d.position=='defenseMen','D',np.where(d.position=='center','C','W')))
d['pts']=d.goals+d.assists
print('toi quantiles 6s skaters',d[(d.game_mode=='6s')&~d.is_goalie].toi.quantile([.05,.1,.25,.5,.75,.95]).to_dict())
s=d[(d.game_mode=='6s')&(~d.is_goalie)&(~d.dnf)&(d.result!='DNF')&(d.toi>=3000)].copy()
print('rows',s.groupby(['slug','side']).size().to_dict(),'distinct opp',s[s.side=='opp'].pid.nunique())
k=60*60/s.toi
stats=['goals','assists','pts','shots','att','hits','pim','tk','gv','ic','bs','pd','pa','pc','poss','gs','ro','rd','rt','ea']
for c in stats:
    if c not in('ro','rd','rt','ea'): s[c+'_r']=s[c]*k
    else: s[c+'_r']=s[c]
R=[c+'_r' for c in stats]
print('\n1 means by side/pos'); print(s[s.slug=='nhl27'].groupby(['side','pg'])[R].mean().round(1).rename(columns=lambda x:x[:-2]))
print('sd by pos, both sides'); print(s.groupby('pg')[R].std().round(1).rename(columns=lambda x:x[:-2]))
# 2 reliability among our regulars inside position group, title nhl27 (>=15 GP at the pos)
def rel(x,c):
    g=x.groupby('pid')[c]; n=g.count(); k=n[n>=15].index; x=x[x.pid.isin(k)]; g=x.groupby('pid')[c]
    n=g.count(); m=g.mean(); a=len(n); N=n.sum()
    ssb=(n*(m-x[c].mean())**2).sum(); ssw=((x[c]-x.pid.map(m))**2).sum()
    msb=ssb/(a-1); msw=ssw/(N-a); n0=(N-(n**2).sum()/N)/(a-1); vb=max((msb-msw)/n0,0); icc=vb/(vb+msw)
    return a,icc,(np.inf if icc<=0 else (0.7/0.3)*(1-icc)/icc)
us=s[(s.side=='us')&(s.slug=='nhl27')]
print('\n2 ICC (share of one game that is the player) and games for 0.70 reliability; ours, within F / D')
for nm,sub in (('F',us[us.pg!='D']),('D',us[us.pg=='D'])):
    print(nm,'players',rel(sub,'gs_r')[0]); print('  '+', '.join(f"{c}:{rel(sub,c+'_r')[1]:.2f}/{rel(sub,c+'_r')[2]:.0f}g" for c in stats))
# 3 what wins: team diffs vs goal diff
g=s.groupby(['mid','side'])[['goals','assists','shots','att','hits','pim','tk','gv','ic','bs','pd','pa','pc','poss','gs','ro','rd','rt','ea']].agg(['sum','count'])
cnt=g[('goals','count')].unstack(); ok=cnt[(cnt.us>=4)&(cnt.opp>=4)].index
m=s.groupby(['mid','side'])[['shots','att','hits','pim','tk','gv','ic','bs','pd','pa','pc','poss','gs','ro','rd','rt','ea']].mean().unstack()
df=pd.DataFrame({c:m[c]['us']-m[c]['opp'] for c in m.columns.levels[0]}).loc[ok]
res=s.drop_duplicates('mid').set_index('mid'); sd=s[s.side=='us'].drop_duplicates('mid').set_index('mid'); df['gd']=sd.sf-sd.sa
print('\n3 games',len(df),'corr of per-player differential with goal difference'); print(df.corr()['gd'].round(2).to_dict())
X=df[['shots','att','hits','pim','tk','gv','ic','bs','pd','pa','pc','poss']]; Z=(X-X.mean())/X.std(); A=np.c_[np.ones(len(Z)),Z]
b=np.linalg.solve(A.T@A+np.diag([0]+[5]*Z.shape[1]),A.T@df.gd); print('ridge, goals per 1 SD of team diff:',dict(zip(X.columns,b[1:].round(2))), 'R2',round(1-((df.gd-A@b)**2).sum()/((df.gd-df.gd.mean())**2).sum(),2))
# 4 EA ratings from box
print('\n4 EA rating explained by box stats')
cols=['goals','assists','shots','att','hits','pim','tk','gv','ic','bs','pd','pa','pc','poss','pm','fw','fl','df']
for t in ('ro','rd','rt'):
    for pg,x in s.groupby('pg'):
        A=np.c_[np.ones(len(x)),x[cols]]; b,*_=np.linalg.lstsq(A,x[t],rcond=None); r2=1-((x[t]-A@b)**2).sum()/((x[t]-x[t].mean())**2).sum()
        top=sorted(zip(cols,b[1:]*x[cols].std().values),key=lambda q:-abs(q[1]))[:6]; print(t,pg,'R2',round(r2,2),'at 100:',f"{(x[t]>=100).mean():.0%}",[(c,round(v,1)) for c,v in top])
print('corr gs vs ea', s[['gs','ro','rd','rt','ea','pts']].corr().round(2).to_string())
# share of score from points
print('\nshare of game score variance explained by points alone', s.groupby('pg').apply(lambda x: round(np.corrcoef(x.pts,x.gs)[0,1]**2,2),include_groups=False).to_dict())
# 5 repeat opponents
o=s[s.side=='opp'].groupby('pid').size(); print('opp players seen >=3 games',(o>=3).sum(),'>=5',(o>=5).sum())
# ours by pos
print('\n5 ours nhl27 by player/pos'); t=us.groupby(['pid','pg']).agg(gp=('gs_r','size'),gs=('gs_r','mean'),pts=('pts_r','mean'),ro=('ro','mean'),rd=('rd','mean'),rt=('rt','mean'),gv=('gv_r','mean'),tk=('tk_r','mean')); t=t[t.gp>=10]
opp=s[(s.side=='opp')&(s.slug=='nhl27')]
t['gs_pct_vs_opp']=[round((opp[opp.pg==pg].gs_r<v).mean()*100) for (pid,pg),v in t.gs.items()]; print(t.round(1))
# goalies
G=d[d.is_goalie&(d.game_mode=='6s')]; print('\n6 goalie rows', G.groupby(['slug','side','ai']).size().to_dict(),'opp goalies sha median',G[G.side=='opp'].sha.median())
