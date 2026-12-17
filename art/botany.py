"""Branch, leaflet and ground-cover cutouts drawn from branching rules.
Scaled leaf pigments, venation and facing are painted into the alpha atlas.
"""
from pathlib import Path
from PIL import Image,ImageDraw
from math import *
from random import Random
import numpy as np
from scipy import ndimage as ndi
ROOT=Path(__file__).resolve().parents[1]
W=768
S=W/512
rng=Random(3442)
r=rng.random
u=rng.uniform
def xy(o,angle,d):
    return o[0]+sin(angle)*d,o[1]-cos(angle)*d
def color(col,a=1):
    return tuple(int(min(255,max(0,c*a))) for c in col)+(255,)
def sub(p):return (p[0]*S+offset,p[1]*S+offset)
def line(a,b,w,c):
    pen.line([sub(a),sub(b)],fill=c,width=max(1,int(w*S)))
def poly(points,c):
    pen.polygon([sub(p) for p in points],fill=c)
def leaf(p,ang,L,W,col,lobes=0):
    root=xy(p,ang,-L*.15);tip=xy(p,ang,L)
    t=r()
    c=color(col,u(.67,1.31))
    for k in (-1,1):
        m=[root]
        side=.954+(.196*t if k==1 else -.183*t)
        for f,w in ((.119,.6),(.425,1),(.689,.732),(.911,.28)):
            m.append(xy(xy(p,ang,L*f),ang+k*1.571,W*w*u(.68,1.227)))
            if lobes:m.append(xy(xy(p,ang,L*f-.3),ang+k*1.57,W*w*.62))
        m.append(tip)
        poly(m,color(c[:3],side))
    if L>8:line(root,xy(p,ang,L*.86),L*.029,color(col,1.177))
    if L>13:
        for i in [2,3,4,5]:
            a=xy(p,ang,i*.117*L)
            for s in (-1,1):
                line(a,xy(a,ang+s*1.14,W*(.8-i*.049)),.52,color(col,1.048))
def spire(a,ang,L,spread,thick,c,density=1):
    p=a
    for i in range(8):
        t=i/8
        q=xy(p,ang+.5*t,L/8)
        line(p,q,max(.8,thick*(1-t)),color(c,.72))
        for _ in range(round(22*density*(1.-t)+1)):
            k=rng.choice([-1,1])
            v=xy(q,ang+pi*.5*k,spread*(1-t*.54)*r())
            leaf(v,ang+k*u(.13,2.1),u(3,8.5),u(.9,2.7),c)
        p=q
def spray(o,ang,L,order,w,shade,typ):
    q=o
    for j in range(5):
        t=j/5
        a=ang+u(-.201,.201)
        p=xy(q,a,L*.201)
        line(q,p,w*(1-t*.73),color((93,76,44),shade*(.64+.53*t)))
        if order:
            if j or order<2:
                for s in [-1,1]:
                    if r()>.15:
                        b=a+s*u(.45,1.2)*(1-.44*t)
                        spray(p,b,L*u(.299,.606)*(1-t*.39),order-1,w*.452,shade*u(.79,1.27),typ)
        else:
            c=[(85,105,47),(123,129,50),(116,133,66),(96,110,48)][typ]
            for k in (-1,1):
                for _ in range(rng.choice([1,1,1,2]) if typ!=1 else 1):
                    v=xy(p,a+k*u(.85,1.55),u(2,7))
                    line(p,v,.83,color((98,92,42),shade))
                    f=shade*(.786+t*.307)*u(.68,1.21)
                    ang2=a+k*u(.41,1.67)
                    length=[15,12,10,19][typ]*u(.54,1.36)
                    leaf(v,ang2,length,length*u(.23,.41),color(c,f)[:3],int(typ==0))
        q=p
    if not order:leaf(q,ang,13,4,color((103,118,41),shade*1.04)[:3])
def broad(typ):
    for k in [0,-1,1]:
        y=502 if not k else 425
        a=k*u(.51,1.142)
        h=224 if k else 325
        spray((256,y),a,h,2,6.1,u(.66,1.23),typ)
    if typ!=1:
        for i in range(9):
            q=(u(138,370),u(188,356))
            spray(q,u(-1.6,1.6),u(56,116),1,1.85,u(.69,1.43),typ)
def conifer(typ):
    # A branch with staggered secondary fronds and sprays of needles.
    # Avoid solid silhouettes on the outer edge even in the middle mips.
    for br in [0,-1,1] if typ==5 else [0]:
        p=(256,502)
        a=br*.522+u(-.061,.079)
        for j in range(22 if br==0 else 14):
            t=j/(22 if br==0 else 14)
            b=xy(p,a+u(-.22,.22),20.55)
            line(p,b,6.27*(1-t)+.3,color((66,53,35),1+t*.48))
            for s in (-1,1):
                ang=a+u(.692,1.294)*s
                L=u(128,217)*(1-t*.886)*(1 if br==0 else .536)
                c=(76,94,58) if typ==4 else (104,120,59)
                shade=u(.57,1.22)*(.776+t*.526)
                for k in range(12):
                    t2=k/12
                    q=xy(b,ang-s*.125*t2,L*t2)
                    line(b,q,1.63,color((66,66,34),shade))
                    for f in (-1,1):
                        angle=ang+u(.366,1.124)*f
                        for z in range(7):
                            v=xy(q,angle,z*6.02*(1-k/14)*(1.-t*.284))
                            fcol=color(c,shade*u(.63,1.33)*(.662+.181*t2+.048*z))
                            for m in (-1,1):line(v,xy(v,angle+m*u(.23,1.57),u(4.1,13.2)),u(.71,1.318),fcol)
            p=b
def fern():
    # A single arched frond for roots distributed in 3D.
    p=(256,502)
    a0=u(-.13,-.062)
    for j in range(39):
        t=j/39;a=a0+.201*t
        q=xy(p,a,12.25)
        line(p,q,4.38*(1.-t)+.56,color((159,174,79),.56+t*.462))
        if j>1:
            for s in [-1,1]:
                az=a+s*(1.404-t*.525)
                d=191*(sin(t*pi)**.663)*(1-t*.46)*u(.91,1.13)
                b=p
                for i in range(16):
                    f=i/16
                    e=xy(p,az+s*.141*f,d*f)
                    line(b,e,1.611,color((137,166,64),.671+t*.424))
                    for m in (-1,1):
                        v=(5.23+7.13*sin(t*pi))*(1-f*.34)
                        leaf(e,az+m*u(.55,1.04),v,v*.244,color((107,143,54),(.72+.489*t)*u(.77,1.17))[:3])
                    b=e
        p=q
def meadow(typ):
    for i in range(139 if typ==7 else 59):
        origin=(u(115,392),u(467,526))
        angle=u(-.51,.51)
        h=u(121,428)*(1-abs(angle)*.433)
        c=rng.choice([(121,132,54),(104,126,56),(157,146,69),(148,137,68),(171,150,76),(95,102,57)])
        if typ==8:c=(99,121,52)
        w=u(1.33,4.91)*(1 if typ==7 else .428)
        bend=u(.12,.92)*(1 if angle>0 else -1)
        p=origin
        for j in range(12):
            t=j/12;ang=angle+t*t*bend
            q=xy(p,ang,h/12)
            line(p,q,w*(1-t)+.45,color(c,(.493+t*.625)*u(.83,1.13)))
            if typ!=7 and j>1 and j<10:
                for s in (-1,1):leaf(q,ang+u(.514,1.53)*s,h*u(.075,.171),u(4,12),color(c,.645+t*.62)[:3])
            p=q
        if typ==8 and r()<.371:
            for j in range(15):
                col=rng.choice([(225,142,172),(191,74,129),(249,195,206),(176,107,164),(218,147,192)])
                a=j*2.39
                q=xy(p,ang,-j*4)
                center=xy(q,ang+1.57,sin(a)*(9.+j*.87))
                for i in range(5):leaf(center,u(-.31,.31)+i*1.26,u(4,8),3.12,col)
        elif r()<.32:
            for j in range(15):
                q=xy(p,ang,-3*j)
                for s in [-1,1]:leaf(q,ang+s*u(.12,.63),u(7,13),u(.9,2.1),(182,163,95))
def brush():
    def shoot(p,ang,h,n,scale):
        for j in range(7):
            t=j/7
            q=xy(p,ang+u(-.162,.172),h/7)
            line(p,q,(1+1.6*n)*(1-.89*t),color((79,70,41),.451+.661*t))
            if n>0:
                if j%2==0:
                    for side in (-1,1):
                        shoot(q,ang+side*u(.37,1.117),h*u(.249,.476)*(1.-t*.42),n-1,scale*(.796+t*.312))
            else:
                for s in [-1,1]:
                    a=ang+s*u(.61,1.47)
                    length=u(7.21,17.05)
                    c=rng.choice([(106,122,49),(111,118,46),(124,134,61),(153,149,73),(96,121,59)])
                    leaf(q,a,length,length*u(.252,.426),color(c,scale*u(.712,1.134))[:3])
            p=q
    for j in range(13):
        a=u(-.847,.821)
        shoot((u(109,402),u(454,527)),a,u(139,347)*(1.-abs(a)*.37),2,u(.53,1.21))
def canopy(kind):
    if kind in (12,13):
        def branch(p,a,h,w,order):
            s0=rng.choice([-1,1])
            q=p
            for j in range(6):
                b=xy(q,a+u(-.127,.127),h/6)
                line(q,b,w*(1-j*.134),color((72,62,47),u(.67,1.12)))
                if order>0 and (j>1 or order<3):
                    s=(-1)**j*s0
                    branch(b,a*.654+s*u(.462,1.24),h*u(.361,.735),w*.519,order-1)
                q=b
            if order==0:
                x,y=q
                radius=u(24,56)
                c=(83,104,53) if kind==12 else (112,122,54)
                f=u(.5,1.17)
                for j in range(440):
                    a=u(-pi,pi);d=radius*sqrt(r())
                    z=xy(q,a,d);light=.532+.4*cos(a)*d/radius+.422*d/radius
                    leaf(z,a,u(3.4,11.3),u(1.74,4.24),color(c,f*light)[:3])
        branch((255,532),u(-.043,.043),257,26,3)
    else:
        p=(256,521)
        for i in range(45):
            t=i/45;q=xy(p,0,10.87)
            line(p,q,18*(1-t)+1,color((53,47,37)))
            if i>5 or kind==15:
                for s in (-1,1):
                    d=(1.-t)**.83 if kind==14 else sin((.043+t*.954)*pi)**.51
                    h=(u(93,201) if kind==14 else u(44,79))*d
                    a=s*(1.886-.76*t+u(-.245,.24)) if kind==14 else s*u(.368,.987)
                    c=color((67,88,52) if kind==14 else (64,83,42),u(.447,1.124))
                    for j in range(26):
                        f=j/26
                        v=xy(q,a,h*f)
                        line(q,v,2.5,color(c[:3],.66))
                        for k in range(12):
                            dist=u(2,34)*(1-f*.452)
                            w=xy(v,a+u(-1.53,1.53),dist)
                            leaf(w,a+u(-.87,.87),u(4,12),u(1.2,3.9),color(c[:3],u(.6,1.17))[:3])
            p=q
def build():
    global pen,offset
    atlas=Image.new('RGBA',(2048,2048))
    for i in range(16):
        plate=Image.new('RGBA',(W,W) if i<12 else (W*3,W*3))
        offset=0 if i<12 else W
        pen=ImageDraw.Draw(plate)
        if i<4:broad(i)
        elif i<6:conifer(i)
        elif i==6:fern()
        elif i in (7,8,10):meadow(i)
        elif i==9:brush()
        elif i==11:
            for j in range(152):
                a=u(0,tau);d=sqrt(r())*201
                leaf(xy((256,256),a,d),u(-pi,pi),u(9,24),u(5,11),rng.choice([(156,95,34),(193,139,49),(118,74,31),(104,88,39),(156,122,48)]),True)
        else:
            canopy(i)
            bb=plate.getbbox()
            x0,x1=bb[0]-19,bb[2]+19
            if i>=14:x0,x1=min(x0,W+34),max(x1,W*2-34)
            plate=plate.crop((x0,bb[1]-14,x1,bb[3]+7))
        a=np.array(plate.resize((512,512),Image.Resampling.LANCZOS))
        # Fade clipped twigs, then pad RGB through the transparent border for the mip chain.
        v,w=np.mgrid[:512,:512];edge=np.minimum.reduce([v,w,511-v,511-w])
        mask=np.clip((edge-2)/(27 if i<12 else 18),0,1)
        a[:,:,3]=np.uint8(a[:,:,3]*mask)
        valid=a[:,:,3]>28
        k=ndi.distance_transform_edt(~valid,return_distances=False,return_indices=True)
        a[:,:,:3]=a[k[0],k[1],:3]
        atlas.paste(Image.fromarray(a),(i%4*512,i//4*512))
        print(i,round(valid.mean(),2),flush=True)
    atlas.save(ROOT/'public'/'surface'/'botany.webp',quality=96,method=5,exact=True)
    atlas.resize((1024,1024)).save(ROOT/'temp'/'flora.png')
# Life-size terminal twigs. The two sides of each transparent leaflet have
# different pigments and the dark wood remains connected through each fork.
# All six cells use independent local seeds. Rebuilding a single set of
# crowns never changes or re-randomises the understorey.
def tree_spray(species):
    rng=Random(17053+species*37)
    uniform=rng.uniform
    ss=3
    im=Image.new('RGBA',(512*ss,512*ss))
    draw=ImageDraw.Draw(im)
    palette=[(91,114,49),(114,128,50),(114,138,63),(91,117,51),(66,93,61),(87,108,58)]
    tint=palette[species]
    def pixel(p):
        return (round(p[0]*ss),round(p[1]*ss))
    def ink(c,s):
        return tuple(max(1,min(255,round(k*s))) for k in c)+(255,)
    def line(p,q,t,c):
        draw.line((pixel(p),pixel(q)),fill=c,width=max(1,round(t*ss)))
    def side(p,a,u,v):
        # Distance along the vein, then offset along its perpendicular.
        return (p[0]+sin(a)*u+cos(a)*v,p[1]-cos(a)*u+sin(a)*v)
    def wood(p,q,t,light):
        warm=(88,76,51)
        line(p,q,t,ink(warm,light*.773))
        if t>1.3:
            d=t*.16
            line((p[0]-d,p[1]),(q[0]-d,q[1]),t*.32,ink(warm,light*1.36))
    def blade(p,a,L,s):
        if not (8<p[0]<504 and 8<p[1]<501):return
        W=L*uniform(.29,.371)*[1.03,1.31,1.13,1.02][species]
        light=s*uniform(.729,1.274)
        hue=uniform(-.165,.154)
        c=(tint[0]*(1.+hue),tint[1],tint[2]*(1.-.52*hue))
        o=side(p,a,.116*L,0)
        line(p,o,.7,ink(c,light*.67))
        tip=side(o,a,L,0)
        # Opposite lobes alternate their twist. A projecting top half
        # catches the key while its lower neighbour reflects the cool sky.
        which=rng.choice((-1,1))
        if species==0:
            lobes=[(.112,.48),(.233,.69),(.274,.52),(.36,.86),(.477,1.),(.492,.67),(.672,.978),(.731,.851),(.720,.496),(.881,.52)]
        elif species==1:
            lobes=[(.062,.36),(.088,.69),(.272,.626),(.48,1.05),(.491,.461),(.765,.617),(.702,.292)]
        elif species==2:
            lobes=[(.173,.911),(.363,1.),(.429,.766),(.526,.859),(.564,.612),(.669,.641),(.829,.273)]
        else:
            lobes=[(.122,.583),(.303,.933),(.503,1.),(.739,.716),(.871,.304)]
        for hand in (-1,1):
            area=uniform(.745,1.237)
            wing=hand*W*area
            points=[pixel(o)]+[pixel(side(o,a,L*f,wing*w*uniform(.922,1.098))) for f,w in lobes]+[pixel(tip)]
            draw.polygon(points,fill=ink(c,light*(1.+hand*which*.169)))
            if L>18:
                for t in (.299,.487,.656):
                    v=.276 if species==1 else .166
                    line(side(o,a,t*L,0),side(o,a,(t+v)*L,wing*(.914-.474*t)),.317,ink(c,light*1.12))
        line(o,side(o,a,L*.871,0),.59,ink(c,light*1.337))
    def spray(p,a,L,light):
        # A petiole is drawn to each blade. Intermittent empty intervals
        # expose the branch through its younger growth, especially in shade.
        count=round(uniform(4.5,6.8))
        for j in range(count):
            f=j/count
            q=xy(p,a,L/count)
            wood(p,q,1.92-f*1.26,light)
            for hand in (-1,1):
                if rng.random()<.191:continue
                k=1.-f*.18
                length=uniform(14.3,23.4)*[1.,.877,.827,1.06][species]*k
                blade(side(q,a,-.31*L/count if hand<0 else 0,0),a+hand*uniform(.558,1.546),length,light*(.733+.474*f))
            a+=uniform(-.16,.16)
            p=q
        blade(p,a,uniform(18.,23.),light*1.067)
    def broadleaf():
        p=(256.,511.)
        direction=uniform(-.079,.089)
        hand=rng.choice((-1,1))
        for branch in range(12):
            t=branch/12
            a=direction+uniform(-.109,.112)
            q=xy(p,a,36.57)
            wood(p,q,6.136-4.771*t,.933+.26*t)
            if branch>0:
                x=q
                hand*=-1
                b=a+hand*(uniform(.892,1.387)-.361*t)
                extent=uniform(132.,214.)*(1.-max(0.,t-.602)*1.84)
                hue=uniform(.782,1.06)*(.913+.149*t)
                segments=5 if branch<8 else 4
                reverse=rng.choice((-1,1))
                for i in range(segments):
                    f=i/segments
                    y=xy(x,b,extent/segments)
                    wood(x,y,3.713-f*2.559,hue)
                    if i or rng.random()<.513:
                        reverse*=-1
                        c=b+reverse*uniform(.63,1.364)
                        scale=uniform(.643,.963)-.114*f
                        spray(y,c,uniform(63.,101.)*scale,hue*uniform(.79,1.18))
                    b-=hand*uniform(-.08,.213)
                    x=y
                spray(x,b,uniform(42.,81.),hue*1.167)
            p=q
        spray(p,direction,38.,1.16)
    def needles(origin,a,length,tone,count):
        p=origin
        curl=uniform(-.27,.23)/count
        width=uniform(.821,1.184)
        for k in range(count):
            t=k/count
            q=xy(p,a,length/count)
            line(p,q,1.8-1.1*t,ink((91,87,56),tone*.76))
            for hand in (-1,1):
                if rng.random()<.094:continue
                d=uniform(5.,14.)*(1.-.193*t)
                start=side(q,a,-.287*length/count if hand>0 else 0.,0.)
                tip=xy(start,a+hand*uniform(.49,1.221),d)
                line(start,tip,width*uniform(.72,1.591),ink(tint,tone*uniform(.703,1.287)*(.811+.392*t)))
            p=q
            a+=curl
    def silver_fir():
        p=(256.,511.)
        direction=uniform(-.044,.088)
        count=14 if species==4 else 16
        hand=1
        for branch in range(count):
            t=branch/count
            q=xy(p,direction,452/count)
            wood(p,q,6.85-5.253*t,.877+.25*t)
            direction+=uniform(-.058,.064)
            if branch:
                for sign in ([hand,-hand] if branch%5==1 else [hand]):
                    a=direction+sign*(uniform(.894,1.417)-.272*t)
                    L=uniform(165.,233.)*(1.-.871*t**1.36)
                    spread=round(3+L/31)
                    bloom=uniform(.771,1.164)*(.793+.255*t)
                    x=q
                    for i in range(spread):
                        f=i/spread
                        y=xy(x,a,L/spread)
                        wood(x,y,3.04-1.97*f,bloom)
                        for s in (-1,1):
                            if rng.random()<.267:continue
                            length=uniform(33.,69.)*(1.-.46*f)
                            b=a+s*uniform(.426,1.1)
                            needles(y,b,length,bloom*uniform(.73,1.321),max(6,round(length/3.15)))
                        a-=sign*uniform(.01,.117)
                        x=y
                    needles(x,a,uniform(24.,41.),bloom*1.091,11)
                hand=-hand
            p=q
        needles(p,direction,39.,1.34,15)
    if species<4:broadleaf()
    else:silver_fir()
    # Microscopic variation within opaque tissue. Keep a strong alpha edge
    # on thin twigs through filtering. Pad only colour so mip edges stay green.
    a=np.array(im.resize((512,512),Image.Resampling.LANCZOS))
    y,x=np.mgrid[:512,:512]
    border=np.minimum.reduce([x,y,511-x])
    mask=np.clip((border-2)/23,0,1)
    alpha=(a[:,:,3]/255.)**(.791 if species<4 else .693)
    a[:,:,3]=np.uint8(255*mask*alpha+.5)
    valid=a[:,:,3]>39
    d=ndi.distance_transform_edt(~valid,return_distances=False,return_indices=True)
    a[:,:,:3]=a[d[0],d[1],:3]
    return a
def tree_cells(write=True):
    # A lossless splice keeps the exact decoded data for every other cell.
    from io import BytesIO
    path=ROOT/'public'/'surface'/'botany.webp'
    atlas=np.array(Image.open(path).convert('RGBA'))
    for i in range(6):
        x=i%4*512;y=i//4*512
        tile=tree_spray(i)
        alpha=tile[:,:,3].astype(float)/255.
        def occupied(scale):
            m=512//scale
            a=alpha.reshape(m,scale,m,scale).mean((1,3))
            return round(np.mean(a>.412),3)
        print('Spray',i,'alpha mass',round(alpha.mean(),3),'coverage at 512,128,64,32,16',*[occupied(k) for k in (1,4,8,16,32)],flush=True)
        atlas[y:y+512,x:x+512]=tile
    if not write:return
    data=BytesIO()
    Image.fromarray(atlas).save(data,'WEBP',lossless=True,exact=True,method=2)
    result=data.getvalue()
    assert np.array_equal(np.asarray(Image.open(BytesIO(result)).convert('RGBA')),atlas)
    print('Botany data',len(result),'bytes',flush=True)
    path.write_bytes(result)
if __name__=='__main__':
    import sys
    if '--trees' not in sys.argv and '--check-trees' not in sys.argv:build()
    tree_cells('--check-trees' not in sys.argv)
