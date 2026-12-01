import sys, json, numpy as np, cv2
sys.path.insert(0,'.')
from register import *
def coverage(k, sp, pdfdir='C:/Users/alejandre/Documents/unifc/pdfs'):
    g,pm=pdf_wall_mask(f'{pdfdir}/Grundriss {k}.pdf')
    faces=load(f'{sp}/{k}.json')
    b=(min(f.bounds[0] for f in faces),min(f.bounds[1] for f in faces),max(f.bounds[2] for f in faces),max(f.bounds[3] for f in faces))
    dm=dwg_mask(faces,b); H,W=pm.shape
    ink=cv2.dilate((g<120).astype(np.uint8)*255,np.ones((5,5),np.uint8))
    res=cv2.matchTemplate(pm.astype(np.float32),dm.astype(np.float32),cv2.TM_CCORR_NORMED); _,mx,_,loc=cv2.minMaxLoc(res)
    x0,y0,x1,y1=b
    out=[]
    for f in faces:
        if thick(f)>=600 or f.area<1e4: continue
        s=f.buffer(-25) if f.buffer(-25).area>0 else f
        if s.geom_type!='Polygon': s=max(s.geoms,key=lambda a:a.area)
        pts=np.array([[(x-x0)/MM_PX+loc[0],(y1-y)/MM_PX+loc[1]] for x,y in s.exterior.coords],np.int32)
        m=np.zeros_like(pm); cv2.fillPoly(m,[pts],255)
        n=(m>0).sum(); gray=((m>0)&(pm>0)).sum()/max(n,1)
        # ink along the face outline (thin partitions are drawn as two lines, not filled)
        pl=np.array([[(x-x0)/MM_PX+loc[0],(y1-y)/MM_PX+loc[1]] for x,y in f.exterior.coords],np.int32)
        edge=np.zeros_like(pm); cv2.polylines(edge,[pl],True,255,1)
        ink_edge=((edge>0)&(ink>0)).sum()/max((edge>0).sum(),1)
        # long edges only: drop the short jamb lines by looking at the thinnest-direction share is overkill; the jambs are always inked
        c=gray if thick(f)>200 else ink_edge
        out.append((f,c,gray,ink_edge))
    return out,pm,g,loc,b
if __name__=='__main__':
    k,sp=sys.argv[1:3]
    out,pm,g,loc,b=coverage(k,sp); x0,y0,x1,y1=b
    ov=cv2.cvtColor(g,cv2.COLOR_GRAY2BGR)
    for f,c,_,_ in out:
        pts=np.array([[(x-x0)/MM_PX+loc[0],(y1-y)/MM_PX+loc[1]] for x,y in f.exterior.coords],np.int32)
        col=(0,200,0) if c<0.35 else (0,0,255)
        cv2.polylines(ov,[pts],True,col,2)
    print(k,'faces',len(out),'low',sum(o[1]<0.35 for o in out), 'hist',np.histogram([o[1] for o in out],bins=10,range=(0,1))[0])
    cv2.imwrite(f'{sp}/cov-{k}.png',cv2.resize(ov[200:1400,150:2300],None,fx=0.65,fy=0.65))
