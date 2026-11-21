"""Microbenchmark de SHA-256 sobre datos aleatorios sinteticos, sin red.
No equivale a medir IFC/PDF real ni latencia de SMB/K:.
"""
import hashlib, json, os, tempfile, time
from pathlib import Path
out=[]
with tempfile.TemporaryDirectory() as tmp:
    for size_mb in (1,10,32):
        target=Path(tmp)/f'f{size_mb}.bin'
        target.write_bytes(os.urandom(size_mb*1024*1024))
        t0=time.perf_counter()
        digest=hashlib.sha256()
        with target.open('rb') as f:
            for chunk in iter(lambda: f.read(1024*1024),b''):
                digest.update(chunk)
        delta=time.perf_counter()-t0
        out.append({'sizeMiB':size_mb,'elapsedSec':round(delta,4),'throughputMiB_perSec':round(size_mb/delta,2),'digestPrefix':digest.hexdigest()[:12]})
print(json.dumps({'test':'synthetic SHA256 stream local filesystem','measurements':out},indent=2))
