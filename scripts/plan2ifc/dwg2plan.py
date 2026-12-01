"""DWG floor plans -> plan JSON for plan2ifc.mjs.

Reads the entity dumps made by dwginfo.mjs (one JSON per floor, mm), takes the architecture layer
(0-000-IBV-GRUNDRISS), closes its linework into faces and sorts them: thin faces (< 600 mm thick)
are walls, the rest are rooms. Floors share one coordinate frame, so they stack as drawn.

Usage: python dwg2plan.py <out.json> NAME=dump.json:elevation_m [...]
"""
import json, os, sys
from shapely.ops import unary_union
from faces import load, thick

WALL_MAX_THICKNESS_MM = 600
STOREY_HEIGHT_M = 3.0  # assumption: the drawings carry no storey heights
out_path, *specs = sys.argv[1:]
floors = []
for spec in specs:
    name, rest = spec.split('=', 1)
    path, elev = rest.rsplit(':', 1)
    floors.append((name, load(path), float(elev)))

WINDOW_SILL_M, WINDOW_H_M, DOOR_H_M = 0.9, 1.3, 2.1  # assumptions: the plan view carries no heights
MIN_REGISTRATION = 0.5  # below this the scanned PDF does not line up with the DWG: no openings are read

# Doors and windows: only on floors where the scanned PDF registers onto the DWG walls
detected = {}
if os.environ.get('PDF_DIR'):
    from openings import analyse
    for name, _, _ in floors:
        key = name.split(':')[0]
        dump = [s.split('=', 1)[1].rsplit(':', 1)[0] for s in specs if s.startswith(name + '=')][0]
        code = os.path.basename(dump).split('.')[0]
        faces_, res, (_, _, _, _, corr) = analyse(code, os.path.dirname(dump), os.environ['PDF_DIR'])
        ok = corr >= MIN_REGISTRATION
        print(f'{name}: PDF registration {corr:.2f} -> {"openings read" if ok else "skipped"}')
        if ok:
            detected[name] = {r['face']: r['openings'] for r in res if r}

x0 = min(f.bounds[0] for _, fs, _ in floors for f in fs)
y0 = min(f.bounds[1] for _, fs, _ in floors for f in fs)
r = lambda c: [[round((x - x0) / 1000, 3), round((y - y0) / 1000, 3)] for x, y in list(c)[:-1]]

storeys = []
for name, faces, elev in floors:
    walls, rooms = [], []
    found = detected.get(name, {})
    for fi, f in enumerate(faces):
        if f.area < 1e4:  # < 0.01 m2
            continue
        item = {'outer': r(f.exterior.coords)}
        if f.interiors:
            item['holes'] = [r(i.coords) for i in f.interiors]
        if thick(f) < WALL_MAX_THICKNESS_MM:
            opens = [{
                'kind': o['kind'], 'name': ('Fenster ' if o['kind'] == 'window' else 'Tür ') + f'{len(walls) + 1}',
                'cx': round((o['cx'] - x0) / 1000, 3), 'cy': round((o['cy'] - y0) / 1000, 3), 'ang': round(o['ang'], 5),
                'w': round(o['w'] / 1000, 3), 't': round(o['t'] / 1000, 3),
                **({'sill': WINDOW_SILL_M, 'h': WINDOW_H_M} if o['kind'] == 'window' else {'sill': 0, 'h': DOOR_H_M}),
            } for o in found.get(fi, [])]
            if opens:
                item['opens'] = opens
            walls.append(item)
        elif f.area > 1e6:  # rooms of more than 1 m2
            item['name'] = f'Raum {len(rooms) + 1} ({f.area / 1e6:.1f} m2)'
            rooms.append(item)
    hull = unary_union([Polygon_ for Polygon_ in faces])
    polys = [hull] if hull.geom_type == 'Polygon' else list(hull.geoms)
    slab = {'t': 0.25, 'polys': [{'outer': r(p.exterior.coords), **({'holes': [r(i.coords) for i in p.interiors]} if p.interiors else {})} for p in polys]}
    storeys.append({'name': name, 'elevation': elev, 'height': STOREY_HEIGHT_M, 'walls': walls, 'rooms': rooms, 'slab': slab})
    print(f'{name}: {len(walls)} walls, {len(rooms)} rooms')

json.dump({'name': 'Rathaus Laudenbach', 'storeys': storeys}, open(out_path, 'w'), ensure_ascii=False)
