"""Finds doors and windows by comparing the DWG wall faces with what the scanned PDF draws.
For every wall face, slices along its long axis: a slice is 'wall' if the PDF has grey fill there
(thick walls) or ink along its outline (thin partitions), else it is a gap. Runs of gap slices are openings."""
import sys, json, numpy as np, cv2
sys.path.insert(0,'.')
from shapely.geometry import Polygon, box, LineString
from shapely.ops import unary_union
from shapely import affinity
from register import *

STEP=100            # mm per slice
MIN_OPEN, MAX_OPEN = 500, 3600
PRESENT=0.35

def analyse(k, sp, pdfdir='C:/Users/alejandre/Documents/unifc/pdfs'):
    g,pm=pdf_wall_mask(f'{pdfdir}/Grundriss {k}.pdf')
    faces=load(f'{sp}/{k}.json')
    b=(min(f.bounds[0] for f in faces),min(f.bounds[1] for f in faces),max(f.bounds[2] for f in faces),max(f.bounds[3] for f in faces))
    dm=dwg_mask(faces,b)
    res=cv2.matchTemplate(pm.astype(np.float32),dm.astype(np.float32),cv2.TM_CCORR_NORMED); _,corr,_,loc=cv2.minMaxLoc(res)
    ink=cv2.dilate((g<120).astype(np.uint8)*255,np.ones((5,5),np.uint8))
    x0,y0,x1,y1=b
    px=lambda pts: np.array([[(x-x0)/MM_PX+loc[0],(y1-y)/MM_PX+loc[1]] for x,y in pts],np.int32)
    outer=unary_union(faces).exterior if unary_union(faces).geom_type=='Polygon' else None
    hull=unary_union(faces).buffer(1)
    hull=hull if hull.geom_type=='Polygon' else max(hull.geoms,key=lambda p:p.area)
    result=[]
    for fi,f in enumerate(faces):
        if thick(f)>=600 or f.area<1e4: result.append(None); continue
        rect=f.minimum_rotated_rectangle
        c=list(rect.exterior.coords)[:4]
        e1=(c[1][0]-c[0][0],c[1][1]-c[0][1]); e2=(c[2][0]-c[1][0],c[2][1]-c[1][1])
        L1,L2=np.hypot(*e1),np.hypot(*e2)
        (ox,oy),(ex,ey),Lg,T=(c[0],c[1],L1,L2) if L1>=L2 else (c[1],c[2],L2,L1)
        u=((ex-ox)/Lg,(ey-oy)/Lg); v=(-u[1],u[0])
        if f.area/(Lg*T)<0.6 or Lg<MIN_OPEN: result.append({'face':fi,'openings':[]}); continue
        n=int(Lg//STEP); vals=[]
        for i in range(n):
            a=i*STEP; bb=min((i+1)*STEP,Lg)
            quad=Polygon([(ox+u[0]*a+v[0]*-T,oy+u[1]*a+v[1]*-T),(ox+u[0]*bb+v[0]*-T,oy+u[1]*bb+v[1]*-T),(ox+u[0]*bb+v[0]*(2*T),oy+u[1]*bb+v[1]*(2*T)),(ox+u[0]*a+v[0]*(2*T),oy+u[1]*a+v[1]*(2*T))])
            part=f.intersection(quad)
            if part.is_empty or part.area<1: vals.append(1.0); continue
            if part.geom_type!='Polygon': part=max(part.geoms,key=lambda p:p.area)
            if thick(f)>200:
                sh=part.buffer(-25); sh=sh if (not sh.is_empty and sh.geom_type=='Polygon') else part
                m=np.zeros_like(pm); cv2.fillPoly(m,[px(sh.exterior.coords)],255); nn=(m>0).sum()
                vals.append(((m>0)&(pm>0)).sum()/max(nn,1))
            else:
                ed=f.exterior.intersection(quad)
                m=np.zeros_like(pm)
                for ln in (ed.geoms if hasattr(ed,'geoms') else [ed]):
                    if ln.geom_type=='LineString' and ln.length>0: cv2.polylines(m,[px(ln.coords)],False,255,1)
                nn=(m>0).sum(); vals.append(((m>0)&(ink>0)).sum()/max(nn,1))
        absent=np.array(vals)<PRESENT
        # smooth single-slice noise
        sm=absent.copy()
        for i in range(1,n-1):
            if absent[i-1]==absent[i+1]: sm[i]=absent[i-1]
        opens=[]; i=0
        while i<n:
            if sm[i]:
                j=i
                while j<n and sm[j]: j+=1
                w=(j-i)*STEP
                if MIN_OPEN<=w<=MAX_OPEN and (thick(f)>200 or (i>0 and j<n)):  # thin partition: a gap touching its end is not an opening
                    a=i*STEP; bb=j*STEP
                    quad=Polygon([(ox+u[0]*a+v[0]*-T,oy+u[1]*a+v[1]*-T),(ox+u[0]*bb+v[0]*-T,oy+u[1]*bb+v[1]*-T),(ox+u[0]*bb+v[0]*(2*T),oy+u[1]*bb+v[1]*(2*T)),(ox+u[0]*a+v[0]*(2*T),oy+u[1]*a+v[1]*(2*T))])
                    foot=f.intersection(quad)
                    if foot.geom_type=='Polygon' and foot.area>0:
                        mid=((a+bb)/2); cx=ox+u[0]*mid+v[0]*T/2; cy=oy+u[1]*mid+v[1]*T/2
                        exterior=foot.centroid.distance(hull.exterior)<450
                        opens.append({'a':a,'b':bb,'w':w,'t':T,'cx':cx,'cy':cy,'ang':float(np.arctan2(u[1],u[0])),'foot':[list(p) for p in foot.exterior.coords][:-1],'kind':'window' if exterior else 'door'})
                i=j
            else: i+=1
        result.append({'face':fi,'openings':opens})
    return faces,result,(pm,g,loc,b,corr)

if __name__=='__main__':
    k,sp=sys.argv[1:3]
    faces,res,(pm,g,loc,b,corr)=analyse(k,sp); x0,y0,x1,y1=b
    ov=cv2.cvtColor(g,cv2.COLOR_GRAY2BGR); nd=nw=0
    px=lambda pts: np.array([[(x-x0)/MM_PX+loc[0],(y1-y)/MM_PX+loc[1]] for x,y in pts],np.int32)
    for r in res:
        if not r: continue
        for o in r['openings']:
            col=(255,120,0) if o['kind']=='door' else (0,170,0)
            cv2.fillPoly(ov,[px(o['foot'])],col); nd+=o['kind']=='door'; nw+=o['kind']=='window'
    print(k,'corr',round(corr,2),'doors',nd,'windows',nw)
    cv2.imwrite(f'{sp}/open-{k}.png',cv2.resize(ov[200:1400,150:2300],None,fx=0.65,fy=0.65))
