import json, sys, fitz
from shapely.geometry import LineString
from shapely.ops import unary_union, polygonize
def load(path, layer='0-000-IBV-GRUNDRISS'):
    E=json.load(open(path)); lines=[]
    for e in E:
        if e['layer']!=layer: continue
        if e['type']=='LWPOLYLINE':
            pts=[(v['x'],v['y']) for v in e['vertices']]
            if e['flag']&1: pts.append(pts[0])
            if len(pts)>1: lines.append(LineString(pts))
        elif e['type']=='LINE':
            lines.append(LineString([(e['startPoint']['x'],e['startPoint']['y']),(e['endPoint']['x'],e['endPoint']['y'])]))
    return list(polygonize(unary_union(lines)))
def thick(f): return f.area/(f.length/2)
if __name__=='__main__':
    faces=load(sys.argv[1]); out=sys.argv[2]
    xs=[b for f in faces for b in (f.bounds[0],f.bounds[2])]; ys=[b for f in faces for b in (f.bounds[1],f.bounds[3])]
    x0,x1,y0,y1=min(xs),max(xs),min(ys),max(ys); s=1500/(x1-x0); H=int((y1-y0)*s)+20
    doc=fitz.open(); pg=doc.new_page(width=1520,height=H)
    for f in sorted(faces,key=lambda f:-f.area):
        t=thick(f); wall=t<600
        pts=[fitz.Point((x-x0)*s+10,(y1-y)*s+10) for x,y in f.exterior.coords]
        sh=pg.new_shape(); sh.draw_polyline(pts); sh.finish(width=0.5,color=(0,0,0),fill=(0.35,0.35,0.4) if wall else (0.92,0.95,1)); sh.commit()
    pg.get_pixmap(dpi=72).save(out)
    print(len(faces),'faces; walls',sum(thick(f)<600 for f in faces))
