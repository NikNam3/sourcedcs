# python3 -I pick.py <plan> <no> < bench output   one way in every variant
import sys,json
for l in sys.stdin:
    o=json.loads(l)
    if o['plan']==sys.argv[1]:
        for x in o['out'].splitlines():
            if x.split()[1]==sys.argv[2]: print('  ',o['v'],'|',x.split('| new')[1])
