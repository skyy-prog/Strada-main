"""Build the two original glider meshes used at the lakeside and high pass.
Blender is Z up, the birds face north. No camera, lights or image operations.
"""
from pathlib import Path
from math import sin, cos, pi, tau
from random import Random
import struct
import bpy

ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
scene=bpy.context.scene

def sat(x):return min(255,max(0,round(x)))
def tint(col,gain):return tuple(sat(c*gain) for c in col)
def mix(a,b,x):return a*(1-x)+b*x
def bend(co,shoulder,elbow,upper,lower):
    x,y,z=co
    s=1 if x>=0 else -1
    r=abs(x)
    a=min(r,elbow)-shoulder
    b=max(0,r-elbow)
    t=upper if r<elbow else lower
    wx=shoulder+a*cos(upper)+b*cos(lower)-(z-.024)*sin(t)
    wz=.024+a*sin(upper)+b*sin(lower)+(z-.024)*cos(t)
    return (s*wx,y,wz)

class Bird:
    def __init__(self,name,number,span,shoulder,elbow):
        self.name=name
        self.number=number
        self.span=span
        self.root=shoulder
        self.elbow=elbow
        self.pos=[]
        self.tone=[]
        self.movable=[]
        self.faces=[]
        self.rng=Random(number*70+12)

    def point(self,p,col,wing=False):
        self.pos.append(p)
        self.tone.append(col)
        self.movable.append(wing)
        return len(self.pos)-1

    def hull(self,stations,light,dark,steps=10):
        first=len(self.pos)
        for i,(y,z,w,h) in enumerate(stations):
            a=len(self.pos)
            for k in range(steps):
                f=tau*k/steps
                col=dark if sin(f)<-.13 else light
                self.point((w*cos(f),y,z+h*sin(f)),col)
            if not i:continue
            for k in range(steps):
                u=a+k;v=a+(k+1)%steps
                self.faces.append((u-steps,u,v,v-steps))
        self.faces.append(tuple(first+i for i in range(steps)))
        self.faces.append(tuple(len(self.pos)-i-1 for i in range(steps)))

    def wing(self,s,stations,top,under):
        last=None
        for x,y0,y1,z,camber in stations:
            row=[]
            for j,(f,t) in enumerate([(0,.0),(.244,1),(.694,.52),(1,0),(.726,-.33),(.233,-.55)]):
                c=top if j<=2 else under
                row.append(self.point((s*x,mix(y1,y0,f),z+t*camber),c,True))
            if last:
                for i in range(6):
                    j=(i+1)%6
                    face=(last[i],last[j],row[j],row[i])
                    self.faces.append(face if s>0 else face[::-1])
            last=row

    def feather(self,a,b,width,color,roll=.007,attached=True):
        x,y,z=a
        dx=b[0]-x;dy=b[1]-y;dz=b[2]-z
        length=max(.001,(dx*dx+dy*dy)**.5)
        nx=-dy/length;ny=dx/length
        p=self.point(a,color,attached)
        for f,w in [(.24,.89),(.7,1),(.957,.531)]:
            k=len(self.pos)
            for l in (-1,1):
                off=l*w*width*.5
                self.point((x+dx*f+nx*off,y+dy*f+ny*off,z+dz*f+roll*sin(pi*f)+l*.002),tint(color,1+l*.045),attached)
            if f==.24:self.faces.append((p,k,k+1))
            else:self.faces.append((k-2,k,k+1,k-1))
        self.point(b,tint(color,.856),attached)
        self.faces.append((k,k+2,k+1))

    def bird(self):
        big=self.number==1
        g=1.38 if big else 1
        mantle=(86,61,40) if big else (149,161,173)
        crown=(147,105,58) if big else (242,241,231)
        belly=(75,54,38) if big else (224,225,222)
        primaries=(47,39,33) if big else (51,54,57)
        bill=(191,148,48) if big else (224,163,42)
        self.hull([(y*g,z*g,w*g,h*g) for y,z,w,h in [
            (-.232,.013,.012,.008),(-.137,.006,.052,.033),(-.081,.002,.071,.061),
            (.031,0,.082,.069),(.101,.004,.064,.057),(.164,.023,.039,.037),
            (.189,.034,.046,.048),(.213,.039,.041,.039),(.232,.036,.023,.022)]],mantle,belly,12)
        self.hull([(y*g,z*g,w*g,h*g) for y,z,w,h in [
            (.132,.041,.013,.012),(.17,.057,.032,.026),(.191,.054,.042,.032),(.218,.047,.034,.029),(.232,.037,.021,.022)]],crown,belly)
        self.hull([(y*g,z*g,w*g,h*g) for y,z,w,h in [
            (.209,.029,.019,.016),(.236,.027,.016,.014),(.277,.021,.008,.01),(.285,.009,.002,.002)]],bill,tint(bill,.523),7)
        for s in (-1,1):
            # Tiny charcoal eye set into the lighter head.
            ox=s*.037*g
            p=[]
            for k in range(6):
                a=tau*k/6
                p.append(self.point((ox,.209*g+.005*cos(a)*g,.053*g+.005*sin(a)*g),(24,17,11)))
            self.faces.append(tuple(p if s>0 else p[::-1]))
            if big:
                profile=[(.053,-.147,.107,.026,.046),(.142,-.134,.129,.054,.036),(.326,-.137,.157,.093,.027),
                  (.517,-.157,.139,.124,.02),(.67,-.172,.106,.157,.017),(.793,-.171,.068,.164,.009),(.881,-.127,.022,.184,.006)]
            else:
                profile=[(.038,-.078,.081,.021,.029),(.126,-.094,.068,.077,.022),(.293,-.083,.113,.082,.018),
                  (.398,-.091,.103,.071,.017),(.519,-.089,.055,.048,.012),(.671,-.091,-.012,.025,.005),(.713,-.088,-.051,.023,.002)]
            self.wing(s,profile,mantle,belly)
            # Secondary feathers overlap the trailing edge in a shallow arc.
            for j in range(14):
                f=j/13
                a=profile[:]
                x=mix(.091 if big else .078,.824 if big else .603,f)
                k=1
                while k<len(a)-1 and a[k][0]<x:k+=1
                t=(x-a[k-1][0])/(a[k][0]-a[k-1][0])
                y=mix(a[k-1][1],a[k][1],t)
                z=mix(a[k-1][3],a[k][3],t)
                end=.084 if big else .052
                c=tint(mantle if big else belly,self.rng.uniform(.72,1.02))
                self.feather((x*s,y+.064,z),(s*(x+.021),y-end*(.82+.18*cos(f*6)),z-.014),.071 if big else .052,c,-.004)
            if big:
                fingers=[(1.057,.069,.271),(1.113,.011,.259),(1.121,-.068,.252),
                   (1.109,-.143,.241),(1.072,-.222,.232),(1.006,-.256,.203),(.942,-.281,.18),(.86,-.265,.167)]
                for k,(x,y,z) in enumerate(fingers):
                    self.feather((s*.737,.052-k*.023,.158),(s*x,y,z),.075,tint(primaries,1+.054*k),.009)
            else:
                for k in range(7):
                    c=tint(primaries,.82+.068*k)
                    self.feather((s*.553,.019-.013*k,.035),(s*(.801-.017*k),-.096-.018*k,.026+.004*k),.04,c)
            # A fan tail with a small centre notch.
            for j in range(5):
                x=(.006+j*.019)*g
                back=(.346-j*.012)*g if big else (.316+j*.005)*g
                self.feather((s*x*.329,-.116*g,.018),(s*x,-back,.022-.002*j),.037*g,tint(primaries if big else belly,.89+.021*j),0,False)

    def pack(self,out):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.pos,[],self.faces);mesh.update()
        assert not mesh.validate(), 'Invalid topology'
        color=mesh.color_attributes.new(name='Plumage',type='BYTE_COLOR',domain='POINT')
        for a,c in zip(color.data,self.tone):a.color_srgb=(*(k/255 for k in c),1.)
        mat=bpy.data.materials.new(self.name+'   /   Plumage')
        mat.use_nodes=True
        v=mat.node_tree.nodes.new('ShaderNodeVertexColor');v.layer_name='Plumage'
        mat.node_tree.links.new(v.outputs['Color'],mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
        mesh.materials.append(mat)
        for face in mesh.polygons:face.use_smooth=True
        obj=bpy.data.objects.new(self.name,mesh);scene.collection.objects.link(obj)
        obj.location.y=self.number*1.77
        obj.shape_key_add(name='Glide',from_mix=False)
        for name,a,b in [('Upstroke',.607,.195),('Downstroke',-.371,-.706)]:
            key=obj.shape_key_add(name=name,from_mix=False)
            for i,(p,wing) in enumerate(zip(self.pos,self.movable)):
                if wing:key.data[i].co=bend(p,self.root,self.elbow,a,b)
        mesh.calc_loop_triangles()
        out.write(struct.pack('<IIff',len(self.pos),len(mesh.loop_triangles)*3,self.root,self.elbow))
        for i,p in enumerate(self.pos):
            n=mesh.vertices[i].normal
            out.write(struct.pack('<6f4B',p[0],p[2],-p[1],n.x,n.z,-n.y,*self.tone[i],int(self.movable[i])))
        for f in mesh.loop_triangles:out.write(struct.pack('<3H',*f.vertices))
        if out.tell()%4:out.write(b'\0\0')
        print(self.name,len(self.pos),'vertices',len(mesh.loop_triangles),'triangles')
with open(ROOT/'public'/'models'/'ali.bin','wb') as out:
    out.write(b'ALI1')
    for args in [('Gabbiano   /   Lakeshore',0,1.602,.038,.398),('Aquila   /   High pass',1,2.242,.053,.517)]:
        bird=Bird(*args);bird.bird();bird.pack(out)
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'Ali.blend'),compress=True)
