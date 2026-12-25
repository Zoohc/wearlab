import json, sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
d = json.load(open(sys.argv[1])); V = np.array(d['V']).reshape(-1, 3); J = d['J']
fig, ax = plt.subplots(1, 2, figsize=(13, 12))
keys = ['root','spine05','spine04','spine03','spine02','spine01','neck01','neck02','neck03','head','clavicle.L','shoulder01.L','upperarm01.L','upperarm02.L','lowerarm01.L','lowerarm02.L','wrist.L','pelvis.L','upperleg01.L','upperleg02.L','lowerleg01.L','lowerleg02.L','foot.L']
for a, (i, j, nm) in zip(ax, [(0, 1, 'front (x,y)'), (2, 1, 'side (z,y)')]):
    a.scatter(V[:, i], V[:, j], s=0.15, c='#999')
    for k in keys:
        h, t = J[k]['h'], J[k]['t']; a.plot([h[i], t[i]], [h[j], t[j]], '-o', ms=3, lw=1.2)
        a.annotate(k.replace('.L',''), (h[i], h[j]), fontsize=6, color='red')
    a.set_aspect('equal'); a.set_title(nm); a.grid(True, lw=0.3); a.set_yticks(np.arange(-8, 10, 1))
plt.tight_layout(); plt.savefig(sys.argv[2], dpi=70)
