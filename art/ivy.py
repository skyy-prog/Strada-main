"""Passo • Edera e sassifraga

Trailing ivy, stonecrop and tussocks built on the four original boulders.
Coordinates during construction are X across the road, Y up, Z behind
the car. Each guide is converted to Blender's Z-up convention on import.

python -B art/ivy.py --estimate
blender --background --factory-startup --threads 1 --python-exit-code 1 --python art/ivy.py
blender --background --factory-startup --threads 1 --python-exit-code 1 --python art/ivy.py -- --audit
"""
from collections import Counter
import gzip
import json
from math import cos, sin, sqrt, hypot, pi, tau
from pathlib import Path
from random import Random
import struct
import sys
import zlib

ROOT=Path(__file__).resolve().parents[1]
GUIDE=ROOT/'public'/'models'/'pass.bin'
MODEL=ROOT/'public'/'models'/'ivy.bin'
SOURCE=ROOT/'art'/'Ivy.blend'
UP=(0.,1.,0.)
ZERO=(0.,0.,0.)
LABELS=('Naso','Gola','Corno','Muro')


def add(a,b):
    return (a[0]+b[0],a[1]+b[1],a[2]+b[2])


def mul(a,x):
    return (a[0]*x,a[1]*x,a[2]*x)


def sub(a,b):
    return (a[0]-b[0],a[1]-b[1],a[2]-b[2])


def dot(a,b):
    return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]


def cross(a,b):
    return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])


def unit(a):
    t=hypot(*a)
    if t<1.e-10:raise ValueError('Zero length direction')
    return mul(a,1./t)


def mix(a,b,t):
    return add(a,mul(sub(b,a),t))


def clamp(x,a=0.,b=1.):
    return max(a,min(b,x))


def offset(a,b,t):
    return (a[0]+t*b[0],a[1]+t*b[1],a[2]+t*b[2])


def native(p):
    return p[0],-p[2],p[1]


def game(p):
    return p[0],p[2],-p[1]


class Rock:
    def __init__(self,index,points,faces,checksum):
        self.index=index
        self.name=LABELS[index-5]
        self.points=points
        self.faces=faces
        self.checksum=checksum
        self.slab={}
        connected=[set() for _ in points]
        for face in faces:
            for i in face:connected[i].update(face)
        count=0
        for i in range(len(points)):
            if i in self.slab:continue
            stack=[i]
            while stack:
                q=stack.pop()
                if q in self.slab:continue
                self.slab[q]=count
                stack.extend(connected[q])
            count+=1
        self.slabs=count
        self.surveys={}

    def survey(self,key):
        if key not in self.surveys:
            self.surveys[key]=Survey(self,DIRECTIONS[key])
        return self.surveys[key]


def guides():
    data=GUIDE.read_bytes()
    p=0
    for j in range(11):
        start=p
        n,t=struct.unpack_from('<II',data,p)
        p+=8
        pos=p
        p+=n*48
        faces=p
        p+=t*4
        if not 5<=j<=8:continue
        v=[struct.unpack_from('<3f',data,pos+i*48) for i in range(n)]
        f=[struct.unpack_from('<3I',data,faces+i*12) for i in range(t//3)]
        yield Rock(j,v,f,zlib.crc32(data[start:p]))
    assert p==len(data)


# Each survey follows a distinct exposed face. The slab column is the
# connected component, so transitions in depth can identify true joints.
DIRECTIONS={
    'west':(-1.,.208,.082),
    'spur':(-.728,.278,.612),
    'nose':(-.31,.284,1.),
    'east':(.747,.286,.731),
    'rim':(-.857,.217,-.496),
    'lip':(.961,.378,.037)
}


class Hit:
    __slots__=('a','b','height','p','n','slab','face','gap','exposure')

    def __init__(self,a,b,height,p,n,slab,face,gap,exposure):
        self.a=a
        self.b=b
        self.height=height
        self.p=p
        self.n=n
        self.slab=slab
        self.face=face
        self.gap=gap
        self.exposure=exposure


class Survey:
    def __init__(self,rock,direction):
        self.rock=rock
        self.D=unit(direction)
        self.U=unit(cross(UP,self.D))
        self.V=unit(cross(self.D,self.U))
        self.records=[]
        self.by_bin={}
        for i,face in enumerate(rock.faces):
            p,q,r=(rock.points[j] for j in face)
            n=unit(cross(sub(q,p),sub(r,p)))
            exposure=dot(self.D,n)
            if exposure<.0004:continue
            a,b,z=self.local(p)
            a1,b1,z1=self.local(q)
            a2,b2,z2=self.local(r)
            lo=min(a,a1,a2)
            hi=max(a,a1,a2)
            bottom=min(b,b1,b2)
            top=max(b,b1,b2)
            aa,ab=a1-a,b1-b
            ba,bb=a2-a,b2-b
            det=aa*bb-ab*ba
            rec=(lo,hi,bottom,top,a,b,z,bb/det,-ba/det,-ab/det,aa/det,z1-z,z2-z,
                 i,n,rock.slab[face[0]],exposure)
            self.records.append(rec)
            for cell in range(int((lo+2)*12),int((hi+2)*12)+1):
                self.by_bin.setdefault(cell,[]).append(rec)

    def local(self,p):
        return dot(p,self.U),dot(p,self.V),dot(p,self.D)

    def height(self,u,v,full=False):
        best=-5.
        alt=-5.
        winning=None
        slab=-1
        for rec in self.by_bin.get(int((u+2)*12),()):
            if u<rec[0] or u>rec[1] or v<rec[2] or v>rec[3]:continue
            a=u-rec[4]
            b=v-rec[5]
            i=rec[7]*a+rec[8]*b
            if i<-.000001:continue
            j=rec[9]*a+rec[10]*b
            if j<-.000001 or i+j>1.000001:continue
            t=rec[6]+i*rec[11]+j*rec[12]
            if t>best:
                if rec[15]!=slab:alt=best
                best=t
                slab=rec[15]
                winning=rec
            elif rec[15]!=slab and t>alt:alt=t
        if not full:return best
        if winning is None:return None
        p=add(add(mul(self.U,u),mul(self.V,v)),mul(self.D,best))
        return Hit(u,v,best,p,winning[14],slab,winning[13],best-alt,winning[16])

    def distance(self,p):
        a,b,c=self.local(p)
        return c-self.height(a,b)


def seams(s):
    # Numerically bracket boundaries of overlapping slabs, and follow each
    # crossing back to the exposed crease, never the hidden continuation.
    result=[]
    for col in range(-39,40):
        a=col*.024
        prev=None
        for j in range(39,-7,-1):
            b=.027*j
            h=s.height(a,b,True)
            if h and prev and prev.slab!=h.slab:
                high=prev
                low=h
                for _ in range(9):
                    middle=s.height(a,(high.b+low.b)*.5,True)
                    if middle is None:break
                    if high.slab==middle.slab:high=middle
                    else:low=middle
                if hypot(*sub(high.p,low.p))<.021 and max(high.n[1],low.n[1])>.086:
                    if low.p[1]>.079 and low.height>.051:
                        result.append(low if low.n[1]>high.n[1] else high)
            prev=h
    return result


# Projected crown and shoulder coordinates on the original slabs. The
# final row in each set is a list of targets for real joint intersections.
# Presence, colour and size of each plant vary independently in the game.
LAYOUT=(
    ((('west',-.152,.673,.118,.63),('spur',-.326,.598,.246,.557),
      ('nose',-.186,.344,.34,.484),('west',.531,.444,-.241,.347),
      ('east',.206,.622,.215,.511),('rim',-.088,.642,-.148,.396)),
     (('west',.387,.592),('spur',.216,.308),('nose',-.322,.368),
      ('rim',-.132,.672),('lip',.401,.748))),
    ((('west',-.219,.691,-.133,.613),('spur',-.223,.679,.152,.616),
      ('nose',-.141,.611,.15,.508),('west',.565,.598,.217,.364),
      ('east',.188,.579,.282,.526),('rim',-.281,.356,-.197,.316)),
     (('west',.053,.745),('spur',.064,.526),('nose',-.472,.424),
      ('rim',-.323,.35),('lip',-.186,.704))),
    ((('west',-.238,.754,.182,.598),('spur',-.181,.729,.076,.586),
      ('nose',-.089,.561,.068,.497),('west',.513,.241,.124,.345),
      ('east',.59,.48,-.192,.485),('rim',.062,.502,-.201,.381)),
     (('west',-.552,.281),('spur',.084,.243),('nose',-.265,.19),
      ('rim',-.129,.421),('lip',.138,.591))),
    ((('west',-.239,.732,.085,.633),('spur',.019,.539,.186,.642),
      ('nose',.036,.544,.266,.478),('west',.621,.602,-.185,.333),
      ('east',.373,.478,.148,.47),('rim',-.49,.4,.136,.343)),
     (('west',.055,.588),('spur',-.187,.534),('nose',.039,.627),
      ('rim',-.61,.517),('lip',.33,.527)))
)


def line(s,h,reach,drift,phase):
    # March down the actual skin of the stone. Break at an overhang if
    # the next exposed slab is not contiguous with the current one.
    trace=[(0.,h)]
    length=0.
    q=0.
    for _ in range(220):
        q+=.007
        a=h.a+q*drift+.014*(sin(21*q+phase)-sin(phase))+.006*sin(45*q+.4*phase)*clamp(q*46)
        b=h.b-q
        p=s.height(a,b,True)
        if p is None or p.p[1]<-.28 or p.exposure<.093:break
        step=hypot(*sub(p.p,trace[-1][1].p))
        if step>.032:break
        length+=step
        trace.append((length,p))
        if length>=reach:break
    return trace


def runner(s,origin,reach,drift,phase):
    # Pick a nearby exposed path of the intended length, avoiding steep
    # undercuts that could let a stem bridge a gap in the rock.
    best=-1.e6
    selected=None
    for shift in (0.,.039,-.039,.081,-.081):
        for drop in (0.,.047,-.045,.088):
            a,b=origin
            h=s.height(a+shift,b-drop,True)
            if h is None or h.exposure<.195:continue
            for turn in (drift,-drift*.76):
                trace=line(s,h,reach,turn,phase)
                t,tail=trace[-1]
                merit=1.62*min(reach,t)+.47*(h.p[1]-tail.p[1])+.167*h.height+.076*h.n[1]
                merit-=.672*abs(shift)+.427*abs(drop)+.07*abs(turn-drift)
                if h.gap<.059:merit+=.039
                if merit>best:best,selected=merit,trace
    if not selected or selected[-1][0]<reach*.614:
        raise ValueError(f'No continuous runner for {s.rock.name}, {origin}')
    return selected


def clusters(rock):
    trails,joints=LAYOUT[rock.index-5]
    for i,(side,a,b,drift,reach) in enumerate(trails):
        s=rock.survey(side)
        seed=Random(319734+rock.index*79583+i*827)
        phase=seed.uniform(0.,tau)
        trace=runner(s,(a,b),reach,drift,phase)
        yield i,side,s,seed,trace,drift,phase
    for j,(side,a,b) in enumerate(joints):
        s=rock.survey(side)
        seed=Random(194326+rock.index*45268+j*19)
        candidates=seams(s)
        score=lambda h:abs(h.a-a)+abs(h.b-b)-.136*h.n[1]-.033*h.exposure
        h=min(candidates,key=score)
        yield j+len(trails),side,s,seed,[(0.,h)],0.,0.


# The blade is a real folding fan with five tips, the shoulders, and a
# short petiole. Its centre sits proud of the two outer lobes. Signed UVs
# describe the midrib and side veins in the game at very short distances.
OUTLINE=((0.,-.084),(-.479,-.157),(-.32,.161),(-.593,.404),(-.233,.385),
         (0.,1.),(.218,.395),(.6,.422),(.344,.171),(.479,-.149))
STALK,IVY,GRASS,SEDUM,PETAL,POLLEN=range(6)
KINDS=('Petiole','Edera','Festuca','Sedum','Saxifraga','Pollen')
BARK=(117,94,49)


def tone(rgb,gain):
    return tuple(round(clamp(q*gain,1.,255.)) for q in rgb)


class Patch:
    def __init__(self,index,side,survey,rng,h):
        self.index=index
        self.side=side
        self.s=survey
        self.h=h
        self.seed=rng
        self.name=f'{survey.rock.name} / {index+1:02} {side}'
        self.points=[]
        self.attr=[]
        self.faces=[]
        self.attachments=[]
        self.leaves=0
        self.blades=0

    def v(self,p,anchor,n,k,c,uv=(0.,0.),flex=0.):
        self.points.append(p)
        self.attr.append((anchor,n,k,c,uv,flex))
        return len(self.points)-1

    def face(self,a,b,c):
        if len({a,b,c})!=3:raise AssertionError(self.name)
        p,q,r=(self.points[i] for i in (a,b,c))
        normal=cross(sub(q,p),sub(r,p))
        if hypot(*normal)<1.e-9:raise ValueError(f'Thin triangle in {self.name}')
        if dot(normal,self.attr[a][1])<0:b,c=c,b
        self.faces.append((a,b,c))

    def pair(self,a,b):
        self.face(a[0],a[1],b[1])
        self.face(a[0],b[1],b[0])


def lift(surface,anchor,p,limit=.034):
    # Test the full range of botanical scale changes. A petiole can flex
    # a little to clear an arris, but never span an unsupported cavity.
    required=0.
    for size in (.45,.83,1.21):
        gap=surface.distance(mix(anchor,p,size))
        required=max(required,(.00287-gap)/size)
    return offset(p,surface.D,min(limit,required)),required


def ivy_leaf(g,h,pos,tangent,sign,length,fresh):
    rng=g.seed
    u=rng.uniform
    s=g.s
    normal=unit(mix(h.n,s.D,.437))
    bend=unit(cross(tangent,normal))
    axis=unit(add(mul(tangent,u(.179,.955)),mul(bend,sign*u(.392,1.))))
    side=unit(cross(axis,normal))
    axis=unit(cross(normal,side))
    roll=u(-.354,.354)
    rise=u(.147,.388)
    dist=u(.008,.015)
    half=u(.804,1.058)
    leaf=[]
    for a,b in (*OUTLINE,(0.,.176)):
        x=a*length*half*u(.96,1.05)
        y=b*length*u(.964,1.04)
        z=dist+rise*y+roll*x
        z+=length*(.131-.287*abs(a)-.194*b*b+.042*u(-1.,1.))
        p=add(offset(pos,axis,y+length*.206),add(mul(side,x),mul(normal,z)))
        p,raised=lift(s,pos,p)
        if raised>.047:return False
        n=unit(add(normal,add(mul(side,.531*a-roll),mul(axis,.412*b-rise))))
        leaf.append((p,n,(a,b)))
    # Short leaf stalk. The distal and proximal ends share the precise
    # branch and leaf coordinates at every runtime scale.
    anchor=leaf[0][0]
    tip=g.v(anchor,pos,normal,STALK,(119,103,54))
    a,b=(g.v(offset(pos,side,w),pos,normal,STALK,BARK) for w in (-.00146,.00146))
    g.face(a,b,tip)
    hue=clamp(fresh+u(-.201,.135))
    base=mix((41.,68.,34.),(141.,161.,55.),hue)
    if rng.random()<.028:base=(171.,119.,48.)
    intensity=u(.817,1.119)
    start=len(g.points)
    for p,n,uv in leaf:
        x,t=uv
        pigment=tone(base,(.886+.144*t+.07*abs(x))*intensity)
        g.v(p,pos,n,IVY,pigment,uv,clamp((t+.084)*.862)+abs(x)*.278 if t>-.08 else 0.)
    for j in range(len(OUTLINE)):
        g.face(start+10,start+j,start+(j+1)%10)
    g.leaves+=1
    return True


def stations(trace,rng,branch):
    # Thin the contact chain into internodes while preserving sharp folds.
    keep=[0]
    leaf={0}
    next_node=rng.uniform(.012,.034)
    for i,(length,h) in enumerate(trace[1:],1):
        p=trace[keep[-1]][1]
        if length>=next_node or i==len(trace)-1:
            keep.append(i)
            leaf.add(i)
            next_node=length+rng.uniform(.025,.037)*(1.082 if branch else 1.)
        elif dot(h.n,p.n)<.977:
            if i-1>keep[-1]: keep.append(i-1)
            keep.append(i)
    return keep,leaf


def vine(g,trace,branch=False,attached=None):
    rng=g.seed
    u=rng.uniform
    s=g.s
    keep,leaf=stations(trace,rng,branch)
    last=None
    sign=rng.choice((-1,1))
    targets=[]
    for i in keep:
        length,h=trace[i]
        progress=length/trace[-1][0]
        lo=trace[max(0,i-1)][1]
        hi=trace[min(len(trace)-1,i+1)][1]
        tangent=unit(sub(hi.p,lo.p))
        n=unit(mix(s.D,h.n,.542))
        right=unit(cross(tangent,n))
        height=.0042+sin(length*28.)*.00053
        if not i and not branch:height=-.0043
        pos=offset(h.p,s.D,height) if i or not branch else attached
        w=(.001372+.00181*(1.-progress))*(.71 if branch else 1.)
        colour=tone(BARK,.741+.305*progress)
        pair=[g.v(offset(pos,right,q),pos,n,STALK,colour) for q in (-w,w)]
        if last:g.pair(last,pair)
        last=pair
        g.attachments.append((pos,h.face))
        if not i or i not in leaf:continue
        targets.append((progress,h,pos))
        age=.187+.51*progress+.116*int(branch)
        L=u(.049,.079)*(1.-.354*progress**2)*(.91 if branch else 1.)
        if not ivy_leaf(g,h,pos,tangent,sign,L,age):
            ivy_leaf(g,h,pos,tangent,-sign,L*.86,age)
        if rng.random()<.396-.107*progress:
            ivy_leaf(g,h,pos,tangent,-sign,L*u(.66,.914),age+.103)
        sign*=-1 if rng.random()<.87 else 1
    return targets


def tendril(g,trace,drift,phase):
    targets=vine(g,trace)
    # A branch leaves its parent at an actual stem node. Some shoots take
    # a short cross-joint path, others turn back down under their own weight.
    if g.index in (0,1,2,4):
        t=g.seed.uniform(.11,.38)
        _,h,pos=min(targets,key=lambda x:abs(x[0]-t))
        sign=1 if drift<0 else -1
        reach=trace[-1][0]*g.seed.uniform(.442,.789)
        choices=[line(g.s,h,reach,sign*a,phase+2.199) for a in (.76,.414,1.277,-.693)]
        shoot=max(choices,key=lambda a:a[-1][0])
        if shoot[-1][0]>.123:vine(g,shoot,True,pos)


def open_growth(g,origin,direction,bend,height):
    # A joint can change slope abruptly. Resolve intrusion at both
    # extremes of the growth scale by reorienting the shoot as a whole.
    s=g.s
    for gain in (0.,.273,.478,.65,.82,.947,1.):
        stem=unit(mix(direction,s.D,gain))
        curve=mul(bend,1.-gain*.91)
        tip=mul(add(stem,curve),height)
        mid=mul(offset(stem,curve,.49),height*.49)
        if all(s.distance(offset(origin,d,t))>.0034
               for d,t in ((tip,1.21),(tip,.443),(mid,1.),(tip,.777))):
            return stem,curve
    return s.D,ZERO


def spike(g,origin,direction,side,n,height,w,bend,colour,kind):
    # A tapered blade swept through three sections. The leaf bends from
    # its rooted end only, both in this mesh and in the wind shader.
    last=None
    direction,bend=open_growth(g,origin,direction,bend,height)
    q=cross(side,direction)
    if hypot(*q)>.08:
        n=unit(q)
        side=unit(cross(direction,n))
    succulent=kind==SEDUM
    for t in (0.,.366,.712,1.):
        p=offset(origin,direction,t*height)
        p=offset(p,bend,t*t*height)
        normal=unit(add(n,mul(direction,-t*.613)))
        brightness=(.386+.788*t if not succulent else .641+.62*t)
        paint=tone(colour,brightness)
        if t==1.:
            end=g.v(p,origin,normal,kind,paint,(0.,1.),1.)
            g.face(last[0],last[1],end)
        else:
            width=w*((.284+1.001*sin(pi*t)) if succulent else (1.-.562*t))
            pair=[]
            for sign in (-1,1):
                q=offset(p,side,sign*width)
                nn=unit(offset(normal,side,.247*sign))
                pair.append(g.v(q,origin,nn,kind,paint,(sign,t),t*t))
            if last:g.pair(last,pair)
            last=pair
    g.blades+=1


def saxifrage(g,root,axis,side,L):
    axis,_=open_growth(g,root,axis,ZERO,L)
    n=unit(mix(axis,g.s.D,.42))
    a=unit(cross(n,side))
    b=unit(cross(a,n))
    q=offset(root,axis,L)
    # Only open a flower if the whole corolla has room in the joint.
    for i in range(10):
        p=add(q,add(mul(a,.0161*cos(tau*i/10)),mul(b,.0161*sin(tau*i/10))))
        if any(g.s.distance(mix(root,p,k))<.0033 for k in (.45,.83,1.21)):
            return
    k=[g.v(offset(root,side,d),root,n,STALK,(114,119,51)) for d in (-.00132,.00132)]
    center=g.v(q,root,n,STALK,(150,163,66))
    g.face(k[0],k[1],center)
    offset0=g.seed.random()*tau
    centre=g.v(q,root,n,PETAL,(247,202,96))
    for j in range(5):
        angle=offset0+tau*j/5
        pair=[]
        for t in (-.47,.47):
            p=offset(q,n,.0026)
            p=offset(p,a,.0154*cos(angle+t))
            p=offset(p,b,.0154*sin(angle+t))
            pair.append(g.v(p,root,n,PETAL,(243,226,210)))
        g.face(centre,pair[0],pair[1])
    ids=[g.v(offset(offset(offset(q,n,.004),a,.0065*cos(tau*j/3)),b,.0065*sin(tau*j/3)),
             root,n,POLLEN,(241,160,52)) for j in range(3)]
    g.face(*ids)


def tuft(g):
    h=g.h
    seed=g.seed
    u=seed.uniform
    s=g.s
    face=unit(mix(s.D,h.n,.63))
    up=unit(mix(face,UP,.609))
    side=unit(cross(up,s.D))
    root=offset(h.p,s.D,-.0048)
    g.attachments.append((root,h.face))
    n=seed.randint(13,19)
    for j in range(n):
        angle=tau*(j*.618+.078*u(-1.,1.))
        fan=unit(add(mul(side,cos(angle)),mul(face,sin(angle)*.395+.33)))
        root0=root
        stem=unit(mix(up,fan,u(.109,.455)))
        if dot(stem,s.D)<.42:stem=unit(offset(stem,s.D,.63))
        axis=unit(cross(stem,unit(add(face,mul(side,u(-.81,.81))))))
        normal=unit(cross(axis,stem))
        bend=offset(mul(fan,u(.204,.73)),UP,u(-.811,-.16))
        colour=tone(seed.choice(((111,129,61),(153,150,62),(93,115,43),(119,144,63))),u(.791,1.15))
        spike(g,root0,stem,axis,normal,u(.074,.189),u(.00274,.0058),bend,colour,GRASS)
    if (g.index+g.s.rock.index)%3!=1:
        for j in range(9):
            angle=tau*j/9+.186
            tangent=unit(add(mul(s.U,cos(angle)),mul(s.V,sin(angle))))
            stem=unit(mix(tangent,face,.456))
            axis=unit(cross(stem,face))
            colour=tone((126,151,72) if j%2 else (91,128,76),u(.732,1.13))
            spike(g,root,stem,axis,face,u(.061,.108),u(.009,.014),mul(UP,u(.112,.298)),colour,SEDUM)
    if (g.index+g.s.rock.index)%3==0:
        for j in range(4):
            stem=unit(offset(up,side,u(-.481,.481)))
            saxifrage(g,root,stem,side,u(.13,.229))


def patches(rock):
    for i,side,s,seed,trace,drift,phase in clusters(rock):
        g=Patch(i,side,s,seed,trace[0][1])
        if len(trace)>1:tendril(g,trace,drift,phase)
        else:tuft(g)
        yield g


# --- Native guide meshes and browser export --------------------------------
# Anchors are stored separately from offsets. Scaling a boulder alters the
# path of a vine without turning each leaf into a metre-wide sheet.
ANCHOR=24576
OFFSET=65536


def round3(v,scale):
    return [int(round(q*scale)) for q in v]


def validate(g):
    assert g.faces and g.points
    assert all(0<=i<len(g.points) for f in g.faces for i in f)
    assert len({q for f in g.faces for q in f})==len(g.points)
    for p,(base,n,k,c,t,w) in zip(g.points,g.attr):
        assert hypot(*sub(p,base))<.468
        assert abs(hypot(*n)-1.)<.00003
        assert max(abs(x) for x in t)<1.26
        assert all(0<=x<=255 for x in c)
        assert k in range(len(KINDS))
        assert 0.<=w<=1.
    # These are distances to the precise guide surface at the centre of
    # each stem section, measured outwards along the construction survey.
    for p,i in g.attachments:
        distance=g.s.distance(p)
        assert abs(distance)<.006,(g.name,i,distance)


def estimate():
    summary=Counter()
    for rock in guides():
        plants=list(patches(rock))
        for g in plants:validate(g)
        summary.update({'vertices':sum(len(g.points) for g in plants),
                        'triangles':sum(len(g.faces) for g in plants),
                        'leaves':sum(g.leaves for g in plants),'blades':sum(g.blades for g in plants),
                        'anchors':sum(len(g.attachments) for g in plants)})
        print(rock.name,'•',[len(g.faces) for g in plants],flush=True)
    print(dict(summary),flush=True)


def finishes(bpy):
    palette=((.219,.161,.071),(.084,.184,.023),(.206,.276,.074),(.191,.33,.13),
             (.81,.729,.574),(.831,.47,.063))
    result=[]
    for i,name in enumerate(KINDS):
        m=bpy.data.materials.new(name)
        m['Growth class']=i
        m.diffuse_color=(*palette[i],1.)
        if m.node_tree is None:m.use_nodes=True
        nodes=m.node_tree.nodes
        paint=nodes.new('ShaderNodeVertexColor')
        paint.layer_name='Pigment'
        paint.location=(-473,218)
        shader=next(node for node in nodes if node.type=='BSDF_PRINCIPLED')
        shader.inputs['Roughness'].default_value=(.51 if i==IVY else .73)
        m.node_tree.links.new(paint.outputs['Color'],shader.inputs['Base Color'])
        result.append(m)
    return result


def sculpture(bpy,g,materials):
    mesh=bpy.data.meshes.new(g.name)
    mesh.from_pydata([native(p) for p in g.points],[],g.faces)
    mesh.update()
    assert not mesh.validate(verbose=True,clean_customdata=False)
    mesh['Host']=g.s.rock.index
    mesh['Patch']=g.index
    mesh['Target face']=g.h.face
    mesh['Contact xyz']=list(native(g.h.p))
    mesh['Survey']=g.side
    mesh['Guide checksum']=str(g.s.rock.checksum)
    mesh['Leaves']=g.leaves
    mesh['Blades']=g.blades
    for m in materials:mesh.materials.append(m)
    mesh.polygons.foreach_set('material_index',[g.attr[f[0]][2] for f in g.faces])
    mesh.polygons.foreach_set('use_smooth',[True]*len(g.faces))
    mesh.normals_split_custom_set_from_vertices([native(q[1]) for q in g.attr])
    mesh.attributes.new('Blade normal','FLOAT_VECTOR','POINT').data.foreach_set(
        'vector',[x for q in g.attr for x in native(q[1])])
    mesh.attributes.new('Attachment','FLOAT_VECTOR','POINT').data.foreach_set(
        'vector',[x for q in g.attr for x in native(q[0])])
    mesh.attributes.new('Flex','FLOAT','POINT').data.foreach_set('value',[q[5] for q in g.attr])
    pigment=mesh.color_attributes.new(name='Pigment',type='FLOAT_COLOR',domain='POINT')
    pigment.data.foreach_set('color',[q for _,_,_,c,_,_ in g.attr for q in
                                    ((c[0]/255.)**2.2,(c[1]/255.)**2.2,(c[2]/255.)**2.2,1.)])
    uv=mesh.uv_layers.new(name='Veins')
    uv.data.foreach_set('uv',[x for f in g.faces for j in f for x in g.attr[j][4]])
    mesh.update()
    return mesh


def guide_mesh(bpy,rock,stone):
    mesh=bpy.data.meshes.new('Passo • '+rock.name)
    mesh.from_pydata([native(p) for p in rock.points],[],rock.faces)
    mesh['Passo host']=rock.index
    mesh['Guide checksum']=str(rock.checksum)
    mesh.materials.append(stone)
    mesh.update()
    return mesh


def pack(bpy):
    parts=[m for m in bpy.data.meshes if 'Patch' in m]
    parts.sort(key=lambda m:(m['Host'],m['Patch']))
    buffers=[bytearray() for _ in range(6)]
    data={'anchor':ANCHOR,'offset':OFFSET,'hosts':[]}
    base=0
    count=0
    for rock in guides():
        guide=next(m for m in bpy.data.meshes if m.get('Passo host')==rock.index)
        assert str(rock.checksum)==guide['Guide checksum']
        assert [game(p.co) for p in guide.vertices]==rock.points
        assert [tuple(p.vertices) for p in guide.polygons]==rock.faces
        host={'id':rock.index,'crc':rock.checksum,'first':base,'parts':[]}
        for mesh in parts:
            if mesh['Host']!=rock.index:continue
            assert mesh['Guide checksum']==str(rock.checksum)
            anchors=mesh.attributes['Attachment'].data
            normals=mesh.attributes['Blade normal'].data
            colour=mesh.color_attributes['Pigment'].data
            flex=mesh.attributes['Flex'].data
            metric=mesh.uv_layers['Veins'].data
            code=[m['Growth class'] for m in mesh.materials]
            kinds=[None]*len(mesh.vertices)
            uv=[None]*len(mesh.vertices)
            start=count
            for f in mesh.polygons:
                assert len(f.vertices)==3
                k=code[f.material_index]
                for i,j in zip(f.vertices,f.loop_indices):
                    assert kinds[i] in (None,k)
                    kinds[i]=k
                    uv[i]=metric[j].uv
                buffers[5].extend(struct.pack('<3H',*(base+i for i in f.vertices)))
                count+=3
            lo=[9.]*3
            hi=[-9.]*3
            mean=ZERO
            for i,v in enumerate(mesh.vertices):
                p=game(v.co)
                a=game(anchors[i].vector)
                n=game(normals[i].vector)
                rgb=[round(clamp(q)**(1/2.2)*255.) for q in colour[i].color[:3]]
                buffers[0].extend(struct.pack('<3h',*round3(a,ANCHOR)))
                buffers[1].extend(struct.pack('<3h',*round3(sub(p,a),OFFSET)))
                buffers[2].extend(struct.pack('<4b',*round3(n,127),kinds[i]))
                buffers[3].extend(bytes((*rgb,round(255*clamp(flex[i].value)))))
                buffers[4].extend(struct.pack('<2b',*round3(uv[i],100)))
                mean=add(mean,a)
                for q in range(3):
                    other=a[q]+1.21*(p[q]-a[q])
                    lo[q]=min(lo[q],other,a[q])
                    hi[q]=max(hi[q],other,a[q])
            n=len(mesh.vertices)
            centre=mul(mean,1/n)
            info={'type':mesh['Patch'],'indices':[start,count-start],'vertices':[base,n],
                  'face':mesh['Target face'],'root':game(mesh['Contact xyz']),
                  'centre':round3(centre,ANCHOR),'bounds':round3(lo+hi,ANCHOR),
                  'support':round3(unit(DIRECTIONS[mesh['Survey']]),127)}
            host['parts'].append(info)
            base+=n
        host['count']=base-host['first']
        assert len(host['parts'])==11
        data['hosts'].append(host)
    data['vertices']=base
    data['indices']=count
    assert base<65536
    header=json.dumps(data,ensure_ascii=True,separators=(',',':')).encode('ascii')
    header+=b' '*(-len(header)%4)
    print(f'{base:,} vertices • {count//3:,} triangles in 44 independent patches',flush=True)
    return b''.join([struct.pack('<4sI',b'IVY1',len(header)),header,*buffers])


def build():
    import bpy
    from mathutils import Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    prefs=bpy.context.preferences.filepaths
    prefs.save_version=0
    if hasattr(prefs,'file_preview_type'):prefs.file_preview_type='NONE'
    scene=bpy.context.scene
    scene.name='Passo • Edera e sassifraga'
    scene.render.threads_mode='FIXED'
    scene.render.threads=1
    scene.unit_settings.system='METRIC'
    scene['Survey convention']='Z up. Rocks 5–8 in pass.bin. Dimensions are local to the original guides.'
    scene['Growth']='The attachment attribute shares each root with the stone. The blade offset responds to scale and wind.'
    materials=finishes(bpy)
    stone=bpy.data.materials.new('Passo • guide')
    stone.diffuse_color=(.315,.286,.237,1.)
    for rock in guides():
        group=bpy.data.collections.new(f'{rock.index:02} • {rock.name}')
        scene.collection.children.link(group)
        guide=guide_mesh(bpy,rock,stone)
        base=bpy.data.objects.new(guide.name,guide)
        group.objects.link(base)
        base.location=(0.,(rock.index-6.5)*2.87,0.)
        for g in patches(rock):
            validate(g)
            mesh=sculpture(bpy,g,materials)
            ob=bpy.data.objects.new(mesh.name,mesh)
            group.objects.link(ob)
            ob.parent=base
    for area in bpy.context.screen.areas:
        if area.type!='VIEW_3D':continue
        view=area.spaces.active
        view.overlay.show_overlays=False
        view.shading.color_type='VERTEX'
        view.shading.show_cavity=True
        view.region_3d.view_distance=9.6
        view.region_3d.view_location=(0.,0.,.11)
        view.region_3d.view_rotation=Vector((.924,.377,-.324)).to_track_quat('-Z','Y')
    payload=gzip.compress(pack(bpy),compresslevel=5,mtime=0)
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE),compress=True)
    MODEL.write_bytes(payload)
    print(f'Saved {MODEL.name} • {len(payload):,} bytes',flush=True)


def audit():
    import bpy
    bpy.ops.wm.open_mainfile(filepath=str(SOURCE),load_ui=False,use_scripts=False)
    for m in bpy.data.meshes:
        assert not m.validate(verbose=True,clean_customdata=False),m.name
    assert pack(bpy)==gzip.decompress(MODEL.read_bytes())
    print('Ivy.blend matches the original four guides and the published ivy stream.')


if __name__=='__main__':
    if '--estimate' in sys.argv:estimate()
    elif '--audit' in sys.argv:audit()
    else:build()



