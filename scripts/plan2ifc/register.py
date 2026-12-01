import sys, json, numpy as np, cv2, fitz
sys.path.insert(0,'.')
from faces import load, thick
DPI=150
MM_PX = 25.4/DPI*100  # mm of building per pixel at 1:100
def pdf_wall_mask(pdf):
    p=fitz.open(pdf)[0]; pm=p.get_pixmap(dpi=DPI,colorspace=fitz.csGRAY)
    g=np.frombuffer(pm.samples,np.uint8).reshape(pm.h,pm.w)
    # wall fill is the dominant mid-grey of the scan (differs between scans)
    h,_=np.histogram(g,bins=np.arange(100,236,4)); peak=100+4*int(np.argmax(h))+2
    m=((g>peak-22)&(g<peak+22)).astype(np.uint8)*255
    m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
    return g,m
def dwg_mask(faces,b):
    x0,y0,x1,y1=b; W=int((x1-x0)/MM_PX)+1; H=int((y1-y0)/MM_PX)+1
    m=np.zeros((H,W),np.uint8)
    for f in faces:
        if thick(f)<600:
            pts=np.array([[(x-x0)/MM_PX,(y1-y)/MM_PX] for x,y in f.exterior.coords],np.int32)
            cv2.fillPoly(m,[pts],255)
    return m
if __name__=='__main__':
    k=sys.argv[1]; sp=sys.argv[2]
    g,pm=pdf_wall_mask(f'C:/Users/alejandre/Documents/unifc/pdfs/Grundriss {k}.pdf')
    faces=load(f'{sp}/{k}.json')
    b=(min(f.bounds[0] for f in faces),min(f.bounds[1] for f in faces),max(f.bounds[2] for f in faces),max(f.bounds[3] for f in faces))
    dm=dwg_mask(faces,b)
    print(k,'pdf mask',pm.shape,pm.sum()//255,'dwg mask',dm.shape,dm.sum()//255)
    # place dwg mask on a canvas the size of the pdf, find translation by cross-correlation
    H,W=pm.shape; res=cv2.matchTemplate(pm.astype(np.float32),dm.astype(np.float32),cv2.TM_CCORR_NORMED)
    _,mx,_,loc=cv2.minMaxLoc(res); print('best corr',round(mx,3),'offset px',loc)
    canvas=np.zeros_like(pm); h,w=dm.shape; canvas[loc[1]:loc[1]+h,loc[0]:loc[0]+w]=dm[:H-loc[1],:W-loc[0]]
    ov=cv2.cvtColor(g,cv2.COLOR_GRAY2BGR); ov[canvas>0]=(0.5*ov[canvas>0]+0.5*np.array([0,0,255])).astype(np.uint8)
    cv2.imwrite(f'{sp}/reg-{k}.png',cv2.resize(ov,None,fx=0.6,fy=0.6))
    json.dump({'offset':loc,'bounds':b},open(f'{sp}/reg-{k}.json','w'))
