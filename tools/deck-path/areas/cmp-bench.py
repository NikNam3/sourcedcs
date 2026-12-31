# python3 -I cmp-bench.py [rows] < bench output   per variant what cmp-plans.py says per file
import sys,json,re
n=int(sys.argv[1]) if len(sys.argv)>1 else 3; G={}
for l in sys.stdin:
    o=json.loads(l)
    if o['code']: print('FAILED',o['v'],o['plan'],o['out'][-300:])
    for x in o['out'].splitlines():
        m=re.match(r'(\S+) (\d+) (\S+) (\S+) \| old (none|(\d+) m (\d+)° (\d+) legs) (\d+) ms \[(\w+)\] \| new (none|(\d+) m (\d+)° (\d+) legs) (\d+) ms \[(\w+)\]',x)
        if m: g=m.groups(); G.setdefault(o['v'],[]).append((o['plan'],g[1],g[3],g[5] and (int(g[5]),int(g[6]),int(g[7])),int(g[8]),g[11] and (int(g[11]),int(g[12]),int(g[13])),int(g[14]),g[9],g[15]))
c=lambda w:w[0]+w[1]*.15+w[2]*10
for v,R in sorted(G.items()):
    b=[r for r in R if r[3] and r[5]]; d=sorted(b,key=lambda r:c(r[5])-c(r[3])); e=[c(r[5])-c(r[3]) for r in d]
    print(v or '-',':',len(R),'ways | in pieces',sum(r[7]=='split' for r in R),'->',sum(r[8]=='split' for r in R),'| only old',sum(bool(r[3]) and not r[5] for r in R),'only new',sum(bool(r[5]) and not r[3] for r in R),'| ms',sum(r[4] for r in R),'->',sum(r[6] for r in R),'| m',sum(r[3][0] for r in b),'->',sum(r[5][0] for r in b),'| deg',sum(r[3][1] for r in b),'->',sum(r[5][1] for r in b),'| better',sum(x<-5 for x in e),'worse',sum(x>5 for x in e))
    for r in (d[:n]+d[-n:] if n else []): print('   ',*r)
