# python3 -I cmp-plans.py <files hard.cjs wrote …>   how the ways of the new way finder compare with those of the old one
import sys,re
R=[]
for f in sys.argv[1:]:
    for l in open(f):
        m=re.match(r'(\S+) (\d+) (\S+) (\S+) \| old (none|(\d+) m (\d+)° (\d+) legs) (\d+) ms \| new (none|(\d+) m (\d+)° (\d+) legs) (\d+) ms',l)
        if m: g=m.groups(); R.append((g[0],g[1],g[3],g[5] and (int(g[5]),int(g[6]),int(g[7])),int(g[8]),g[10] and (int(g[10]),int(g[11]),int(g[12])),int(g[13])))
c=lambda w:w[0]+w[1]*.15+w[2]*10
b=[r for r in R if r[3] and r[5]]; d=sorted(b,key=lambda r:c(r[5])-c(r[3])); e=[c(r[5])-c(r[3]) for r in d]
print(len(R),'ways, found by both',len(b),'only old',sum(bool(r[3]) and not r[5] for r in R),'only new',sum(bool(r[5]) and not r[3] for r in R),'| ms',sum(r[4] for r in R),'->',sum(r[6] for r in R),'| m',sum(r[3][0] for r in b),'->',sum(r[5][0] for r in b),'| deg',sum(r[3][1] for r in b),'->',sum(r[5][1] for r in b),'| better',sum(x<-5 for x in e),'worse',sum(x>5 for x in e))
for r in d[-4:]: print('   ',*r)
