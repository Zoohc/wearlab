import json, sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
d = json.load(open(sys.argv[1])); V = np.array(d['V']).reshape(-1, 3); heat = np.array(d['heat']) / 255.0
names = d['names']; par = d['par']; jw = d['jw']
fig, ax = plt.subplots(1, 2, figsize=(13, 12))
for a, (i, j, nm) in zip(ax, [(0, 1, 'front (x,y)'), (2, 1, 'side (z,y)')]):
    a.scatter(V[:, i], V[:, j], s=0.25, c=heat, cmap='coolwarm', vmin=0, vmax=1)
    for n, p in enumerate(par):
        if p >= 0:
            A, B = jw[names[p]], jw[names[n]]; a.plot([A[i], B[i]], [A[j], B[j]], '-k', lw=1.0, marker='o', ms=2.5)
    S = np.array(list(d['sites'].values())); a.scatter(S[:, i], S[:, j], s=10, c='lime', edgecolors='k', linewidths=0.3, zorder=5)
    a.set_aspect('equal'); a.set_title(nm); a.grid(True, lw=0.3); a.set_yticks(np.arange(-0.9, 0.9, 0.1))
plt.tight_layout(); plt.savefig(sys.argv[2], dpi=70)
