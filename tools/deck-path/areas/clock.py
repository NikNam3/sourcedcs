# puts a stopwatch round each part of the finder, in the copy that is measured only
import sys
D=sys.argv[1]
def ed(f,L):
    s=open(D+f).read()
    for a,b in L: assert s.count(a)==1,(f,a[:60],s.count(a)); s=s.replace(a,b)
    open(D+f,'w').write(s)
W="\nconst timed = (k, fn) => (...x) => { const C = (globalThis.CLOCK ??= { t: {}, on: [] }), a = performance.now(); C.on.push(0); try { return fn(...x); } finally { const d = performance.now() - a, inner = C.on.pop(); C.t[k] = (C.t[k] ?? 0) + d - inner; if (C.on.length) C.on[C.on.length - 1] += d; } };\n"
ed('way-bend.js',[("function follow(t,","const follow = (...x) => timed(x[7]?.looks === 1 ? 'curve' : x[5]?.looks === 1 ? 'curve' : 'search', followIt)(...x);\nfunction followIt(t,"),("'use strict';","'use strict';"+W)])
ed('way-circles.js',[("function round(t,","const round = (...x) => timed('circles', roundIt)(...x);\nfunction roundIt(t,"),("function turnPiece(t,","const turnPiece = (...x) => timed('turn piece', turnPieceIt)(...x);\nfunction turnPieceIt(t,"),("  for (const line of linesOf(q)) {","  const lines = linesOf(q), nextLine = timed('line', () => lines.next());\n  for (let L = nextLine(); !L.done; L = nextLine()) { const line = L.value;"),("const whole = byLine(q, t)","const whole = timed('old way whole', byLine)(q, t)"),("'use strict';","'use strict';"+W)])
s=open(D+'way.js').read(); s=s.replace("'use strict';","'use strict';"+W,1); s=s.replace("shortened(one, ","timed('smoothing', shortened)(one, "); open(D+'way.js','w').write(s)
