# python3 -I sum-alone.py [rows] < alone.cjs output
import sys,json,collections
n=int(sys.argv[1]) if len(sys.argv)>1 else 0; R=[json.loads(l) for l in sys.stdin if l.startswith('{')]; b=[r for r in R if r.get('line') and r.get('way')]
c=lambda w:w[0]+.2*w[3]+.15*w[1]+8*w[2]; e=sorted(b,key=lambda r:c(r['line'])-c(r['way']))
q=lambda k:(lambda v:f'{v[len(v)//2]:.0f}/{v[int(len(v)*.9)]:.0f}/{v[-1]:.0f}')(sorted(r[k] for r in R if k in r))
print(len(R),'tows, line alone',len(b),'errors',sum('error' in r for r in R),'| ms middle/90%/most line',q('ms'),'before',q('mw'),'total',round(sum(r.get('ms',0) for r in R)),round(sum(r.get('mw',0) for r in R)))
for i,k in enumerate(['m','deg','legs','pushed m']): print('  ',k,'line',sum(r['line'][i] for r in b),'before',sum(r['way'][i] for r in b))
print('   better by 5+',sum(c(r['line'])-c(r['way'])<-5 for r in b),'worse by 5+',sum(c(r['line'])-c(r['way'])>5 for r in b),'by 30+',sum(c(r['line'])-c(r['way'])>30 for r in b),'| tows with a search',sum(r['notes'].get('isSearched',False) for r in b),'moved',sum(r['notes'].get('moved',0)>0 for r in b))
print('   fails:',collections.Counter(' '.join(w for w in r['notes']['why'].split() if not w.isdigit()) for r in R if 'notes' in r and not r['line']).most_common(6))
F=collections.Counter()
for r in R:
    for k,v in r.get('notes',{}).get('fails',{}).items(): F[' '.join(w for w in k.split() if not w.isdigit())]+=v
print('   tries that failed:',F.most_common(8))
for r in R:
    if 'error' in r: print(r['F'],r['no'],r['error'][:300]); break
for r in (e[-n:] if n else []): print('   ',r['F'],r['no'],r['id'],'line',r['line'],r['ms'],'before',r['way'],r['mw'],r.get('spot'),r['notes'])
