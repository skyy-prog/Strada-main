"""Build the habitat kit in Blender, including branch sockets, leaf clusters,
root buttresses and angular outcrop masters. Export the evaluated mesh data."""
import bpy, bmesh, sys, os, math, mathutils, struct
from mathutils import Vector as V, noise
from math import *
from pathlib import Path
from random import Random
import numpy as np
ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
rng=Random(625)
u=rng.uniform
r=rng.random
def polar(a,h=0):return V((cos(a),sin(a),h))
def clamp(t):return min(1,max(0,t))
def collar(axis,z):
    # Both families carry uniformly spaced trunk rings on a curved spine.
    # Use the actual lean and twist at the socket, even for a bent sapling.
    t=clamp((z-axis[0].z)/(axis[-1].z-axis[0].z))*(len(axis)-1)
    i=min(int(t),len(axis)-2)
    return axis[i].lerp(axis[i+1],t-i),i,t-i
up=V((0,0,1))
def material(name,color,tex=None,clip=False):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    if not m.use_nodes:m.use_nodes=True
    node=m.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value=m.diffuse_color
    node.inputs['Roughness'].default_value=.84
    if tex:
        sampler=m.node_tree.nodes.new('ShaderNodeTexImage')
        sampler.location=(-340,300)
        sampler.image=bpy.data.images.load(str(ROOT/'public'/'surface'/tex))
        m.node_tree.links.new(node.inputs['Base Color'],sampler.outputs[0])
        if clip:m.node_tree.links.new(node.inputs['Alpha'],sampler.outputs[1])
    return m
materials=[material('Larch bark',(.11,.076,.041)),material('Birch',(.34,.325,.28)),material('Leaf crowns',(.12,.22,.036),'botany.webp',True),material('Gneiss',(.23,.211,.195))]
class Builder:
    def __init__(self,seed):
        self.spray=Random(149551+seed*7771)
        self.buttress=Random(65131+seed*419)
        self.pts=[];self.faces=[];self.detail=[];self.tex=[]
    def v(self,p,uv,kind,ao=1,shade=1,sway=0):
        self.pts.append(p);self.tex.append(uv)
        self.detail.extend((kind,ao,shade,sway))
        return len(self.pts)-1
    def branch(self,path,radii,sides,kind=0):
        # Parallel transport prevents a knot from twisting a whole trunk.
        # The UV seam is duplicated and welded in the exported normals.
        last=None;dist=r()*4
        loops=[]
        shade=u(.793,1.112)
        for i,p in enumerate(path):
            q=path[min(len(path)-1,i+1)]-path[max(0,i-1)]
            q.normalize()
            if last is None:last=q.orthogonal()
            x=(last-q*last.dot(q)).normalized()
            y=q.cross(x)
            last=x
            if i>0:dist+=(p-path[i-1]).length*.282
            for j in range(sides+1):
                a=tau*j/sides
                bark=1+.052*sin(a*3+dist)+.026*cos(a*8+dist*.7)+.026*sin(5*a+dist*5.2)
                if sides>=10:
                    # Fluted cambium swells above the root collar.
                    foot=exp(-max(0.,p.z)*1.336)
                    bark*=1.+foot*(.188+.094*sin(a*5+dist*.517)+.056*sin(a*9+dist))
                pos=p+(y*sin(a)+x*cos(a))*radii[i]*bark
                k=self.v(pos,(j/sides,dist),kind,.346+.654*clamp((pos.z+.09)*.447),shade)
                if i and j:self.faces.append((k-sides-2,k-sides-1,k,k-1))
    def flare(self,axis,a,radius,sides,kind):
        # A crest curls down and away from the living trunk. The last ring is
        # completely inside its parent, with a buried toe at the opposite end.
        # Independent variation keeps the surveyed branch sockets unchanged.
        draw=self.buttress.uniform
        turn=draw(-.22,.22)
        strength=draw(.88,1.08)
        def spur(z,k,theta):
            return collar(axis,z)[0]+polar(a+theta)*k*radius
        pts=[spur(draw(-.53,-.42),draw(2.28,2.52),turn),
             spur(draw(-.03,.12),draw(1.53,1.81),turn*.73),
             spur(draw(.43,.79),draw(.98,1.16),-turn*.28),
             spur(draw(1.17,1.74),draw(.31,.53),-turn*.68)]
        self.branch(pts,[strength*radius*k for k in (.172,.524,.338,.115)],sides,kind)
    def card(self,p,a,bend,l,w,cell,shade,tilt=0,ao=.82):
        # Two differently sized *branches*, separated in both pitch and
        # azimuth. Their petioles share the exact socket on the parent limb.
        pick=self.spray.uniform
        conifer=cell>=4
        def frond(angle,el,length,width,index,roll,value,growth):
            axis=polar(angle)*cos(el)+up*sin(el)
            edge=polar(angle+pi/2)
            edge.rotate(mathutils.Quaternion(axis,roll))
            # The younger end turns by only a few degrees in the breeze.
            # A gradual torsion keeps the terminal twig's outline legible.
            top=edge.copy()
            top.rotate(mathutils.Quaternion(axis,pick(-.096,.096)))
            u0=(index%4)/4+.00071;v0=(3-index//4)/4+.00071
            for f,span in ((0.,edge),(1.,top)):
                for hand in (-1,1):
                    q=p+axis*(length*f)+span*(hand*.5*width)
                    coord=(u0+(.24858 if hand>0 else 0.),v0+.24858*f)
                    j=self.v(q,coord,2,ao*(.697+.374*f),value,f*growth)
            self.faces.append((j-3,j-2,j,j-1))
        frond(a,bend,l*pick(.901,1.048),w*pick(.641,.803) if conifer else w*pick(.723,.929),
              cell,tilt,shade,1.)
        # Thin, downward growing secondaries hang away from silver firs.
        # On broadleaf shoots they emerge from alternating sides of a fork.
        if self.spray.random()<(.361 if conifer else .58):
            hand=self.spray.choice((-1,1))
            yaw=a+hand*pick(.339,.884)
            pitch=bend+(-pick(.123,.487) if conifer else pick(-.642,.547))
            pitch=min(1.435,max(-1.273,pitch))
            index=self.spray.choice((4,5)) if conifer else 2 if cell==2 else self.spray.choice((0,1,3))
            twist=tilt+hand*pick(.862,1.493)
            frond(yaw,pitch,l*pick(.467,.742),w*pick(.367,.576),index,twist,
                  shade*pick(.862,1.123),.713)
    def to_blender(self,title):
        mesh=bpy.data.meshes.new(title)
        mesh.from_pydata(self.pts,[],self.faces);mesh.update()
        for mat in materials:mesh.materials.append(mat)
        for p in mesh.polygons:
            p.material_index=int(self.detail[p.vertices[0]*4])
            p.use_smooth=True
        uv=mesh.uv_layers.new(name='Surface')
        for l in mesh.loops:uv.data[l.index].uv=self.tex[l.vertex_index]
        vec=mesh.attributes.new('habitat','FLOAT_COLOR','POINT')
        vec.data.foreach_set('color',self.detail)
        obj=bpy.data.objects.new(title,mesh)
        scene.collection.objects.link(obj)
        return obj
def oak(species):
    tree=Builder(species)
    slender=species==2
    kind=1 if slender else 0
    H=14.85 if slender else 13.73
    R=.301 if slender else .407
    drift=polar(u(0,tau))*u(.016,.099)
    yaw=r()*tau
    root=[]
    radii=[]
    steps=27
    for i in range(-2,steps+1):
        f=i/steps
        z=f*H
        p=up*z+drift*z+polar(f*8+yaw)*(.024+.327*max(f,0))
        p+=polar(.4*yaw-f*10)*sin(2.84*f)*(.159+f*.251)
        p+=polar(f*15+1.184*yaw)*(.064*f)
        root.append(p)
        rad=(1.-pow(max(f,0),1.31)*.939)+.372*exp(-abs(z)*3.3)+.046*sin(25*f)
        radii.append(R*rad)
    for i in range(8):tree.flare(root,i*pi/4+.14*r(),R,6,kind)
    tree.branch(root,radii,18,kind)
    for i in range(8):
        a=yaw+2.4*i
        p=root[8+i]
        d=polar(a,u(.21,.97))
        size=u(.451,1.421)
        # Epicormic shoots. The first pair stay as shortened fracture stubs.
        # Subsequent branches fork towards the canopy, and terminate with
        # articulated leaf sprays at two different levels.
        size*=.37 if i<2 else 1.21
        q=p+d*size+polar(a+1.57)*sin(2.31*i)*.16
        end=q+polar(a+.59,u(.11,.83))*(.218 if i<2 else .53)
        h=R*u(.176,.319)
        shoulder=h*.447
        terminal=h*.228 if i>1 else .009
        tree.branch([p,p+d*size*.48+up*.117,q,end],[h,h*.79,shoulder,terminal],6,kind)
        if i%2==1:
            neck=min(.024,shoulder*.57)
            tree.branch([q,q+up*.18+polar(a+.337)*.2,end+up*.466],[neck,neck*.66,neck*.2],4,kind)
        if i>1:
            original=rng.getstate()
            for sign in (-1,1):
                axis=a+sign*(1.13 if i%2 else .83)
                v=polar(axis,u(.161,.554))
                base=end if sign>0 else q
                knee=base+u(.25,.55)*v+up*.191
                tip=knee+polar(axis+sign*.423,u(-.24,.425))*u(.313,.688)
                neck=.593*(terminal if sign>0 else shoulder)
                socket=base+(q-end).normalized()*neck*1.51 if sign>0 else base
                tree.branch([socket,knee,tip],[neck,.613*neck,.166*neck],4,kind)
                for k,pt in enumerate([base,knee,tip]):
                    L=u(.926,1.836)
                    A=axis+(k-1)*.84
                    tree.card(pt,A,u(-.589,.993),L,L*u(.87,1.14),
                              2 if slender else rng.choice([0,3,1]),u(.823,1.182),u(-1.28,1.281),u(.671,.97))
            rng.setstate(original)
    for j in range(18):
        t=j/18;a=yaw+j*2.399+u(-.14,.28)
        start=10 if species==1 else 11
        k=min(len(root)-2,start+int(18.64*t))
        p=root[k].lerp(root[k+1],r())
        if species==1 and j<4:p+=up*.61
        v=polar(a)
        side=polar(a+pi/2)
        length=(4.841 if not slender else 3.86)*(1-t**2*.69)*u(.83,1.136)
        lift=u(.89,2.84)+(1.32 if slender else .16)
        socket,k,fraction=collar(root,p.z)
        forks=[socket]
        for i in range(1,6):
            f=i*.2
            forks.append(p+v*f*length+side*u(-.31,.31)+up*(lift*(f**.76)+u(-.27,.27)))
        rad=R*u(.38,.62)*(1-.68*t)
        # Taper the scaffold with the trunk and its child laterals in turn.
        # At a terminal fork, seat the lateral inside the final full ring.
        rad=min(rad,.702*(radii[k]+fraction*(radii[k+1]-radii[k])))
        gauge=[rad*s for s in (1,.81,.666,.471,.282,.146)]
        tree.branch(forks,gauge,6,kind)
        for i in range(1,6):
            angle=a+(-1 if i%2 else 1)*u(.51,1.28)
            if i==5:angle=a
            beam=forks[i]
            vec=polar(angle,u(-.09,.81))
            L=u(.723,1.744)
            knee=beam+vec*.46*L+up*.171
            tip=beam+vec*L+up*u(-.341,.49)
            neck=min(rad*.42,gauge[i]*.581)
            socket=beam+(forks[i-1]-beam).normalized()*neck*1.51 if i==5 else beam
            tree.branch([socket,knee,tip],[neck,.621*neck,max(neck*.16,.00068)],4,kind)
            for m in range(3):
                pt=beam if m==0 else knee if m==1 else tip*.732+knee*.268
                az=angle+(m-1)*u(.591,1.21)
                el=u(-.471,1.223) if m!=2 else u(-.22,.44)
                if j<=1:el=max(-.05,el+.1)
                length2=u(1.49,2.64)*(.871 if slender else 1.)
                cell=2 if slender else rng.choice([0,0,1,1,3])
                shade=u(.807,1.163)*(1.076 if species==1 else 1)
                tree.card(pt,az,el,length2,length2*u(.88,1.38),cell,shade,u(-1.26,1.26),.58+.339*t+.075*i)
    for j in range(22):
        tree.card(root[-1],j*2.4,u(.34,1.51),u(1.55,2.52),u(1.67,2.84),kind,u(.77,1.19),u(-2,2))
    return tree.to_blender(['Farnia','Maple','Birch'][species])
def fir(skinny=False):
    tree=Builder(4 if skinny else 3)
    H=13.7 if skinny else 18.9
    a=u(0,tau)
    root=[up*(H*i/21)+polar(a)*.12*sin(.35*i) for i in range(-1,23)]
    tree.branch(root,[.049+(.134 if skinny else .283)*(1-i/24) for i in range(len(root))],14)
    for k in range(2 if skinny else 5,23):
        t=k/23
        for j in range(8):
            a+=2.399
            h=(.79 if skinny else 3.69)*(1-t**1.66)**.628
            h*=u(.72,1.13)
            p=root[k].lerp(root[k+1],r())
            v=polar(a)
            if skinny:
                tree.card(p,a,u(.72,1.2),h+.71,h+.72,4,u(.61,.92),u(-2.44,2.25),.89)
            else:
                h0=u(-1.22,.31)+t*.944
                knee=p+v*h*.58+up*h0*.54
                tip=p+v*h+up*h0
                tree.branch([p,knee,tip],[.071*(1-t*.54),.038,.009],4)
                for m in range(3):
                    pt=p.lerp(tip,m*.271)
                    tree.card(pt,a+u(-.419,.419),atan2(h0,h)+.11*m,h*.727+.31,h*.56+.41,rng.choice([4,4,5]),u(.849,1.19),u(-.95,1.14),.75+.28*t)
                if j%2==0 and k<=18:
                    original=rng.getstate()
                    for side in (-1,1):
                        angle=a+side*u(.87,1.427)
                        base=knee.lerp(tip,r())
                        tree.card(base,angle,u(-1.03,-.254),h*.398+.19,h*.247+.31,4,u(.746,.947),u(-.662,.753),.69+.266*t)
                    rng.setstate(original)
    # Keep extra buttresses out of the survey's main random stream.
    original=rng.getstate()
    for j in range(6):
        tree.flare(root,a+j*tau/6+tree.buttress.uniform(-.191,.191),.142 if skinny else .269,4,0)
    rng.setstate(original)
    return tree.to_blender('Cipresso' if skinny else 'Abete')
def rock(i):
    # Jointed stone along the cut. Build groups of angular spalls around a
    # broad shared bed, each with a separate weathered edge and fault line.
    from mathutils.bvhtree import BVHTree
    noise.seed_set(116+i*613)
    local=Random(1153+i*293)
    draw=local.uniform
    pts,faces,layers=[],[],[]
    lean=draw(.083,.232)
    dip=draw(-.218,.255)
    def flake(x,y,z,rx,ry,rz,a,sides=8,major=False):
        S=sides
        rings=[(-1.,.844),(-.773,1.),(.218,1.016),(.862,.954),(1.,.765)] if major else [(-1.,.75),(-.48,1.),(.743,.937),(1.,.718)]
        ln=draw(-.191,.247)
        off=draw(-.22,.195)
        tilt=draw(-.19,.175)
        slope=.13*(i-1)
        shape=draw(.457,.724)
        profile=[]
        for j in range(S):
            phi=(j+off+draw(-.329,.318))*tau/S
            X,Y=cos(phi),sin(phi)
            X=copysign(abs(X)**shape,X)*draw(.789,1.061)
            Y=copysign(abs(Y)**shape,Y)*draw(.84,1.114)
            profile.append((X,Y,draw(-.147,.134)))
        begin=len(pts)
        value=draw(.764,1.12)
        for k,(h,b) in enumerate(rings):
            for j,(xx,yy,q) in enumerate(profile):
                X=(b*xx+draw(-.064,.074)+h*ln)*rx
                Y=(b*yy+draw(-.107,.091)+h*tilt)*ry
                Z=(h+draw(-.107,.063)+q+xx*draw(-.064,.14))*rz+z
                dx=x+X*cos(a)-Y*sin(a)+Z*lean
                dy=y+Y*cos(a)+X*sin(a)+Z*slope*.41
                dz=Z+dip*dy
                pts.append(V((dx,dy,dz)))
                layers.append(value*(.872+.125*(h+1)*.5))
            off0=begin+k*S
            if k:
                for j in range(S):
                    p0=off0+j;p1=off0+(j+1)%S
                    faces.append((p0-S,p1-S,p1,p0))
        faces.append(tuple(begin+j for j in range(S-1,-1,-1)))
        faces.append(tuple(off0+j for j in range(S)))
    if i<4:
        flake(.153,.03,-.12,.913,1.,.937,draw(-.13,.185),11,True)
        count=4 if i%2 else 3
        for j in range(count):
            w=2./count
            y=-1.+(j+.5)*w+draw(-.072,.083)
            dz=draw(-.06,.22)-.28*abs(y)
            flake(draw(-.62,-.393),y,dz,draw(.328,.571),w*draw(.61,.95),draw(.575,1.089),draw(-.33,.26),7,True)
        for j in range(2):
            flake(draw(-.841,-.623),draw(-.688,.693),draw(-.64,-.201),draw(.151,.379),draw(.136,.486),draw(.173,.402),draw(-.87,.327),6)
    else:
        flake(0,0,0,.94,1.,1.,.146,8,True)
        if i==5:flake(-.426,.32,-.231,.649,.426,.62,-.747,6)
    for k in range(3):
        lo=min(p[k] for p in pts);hi=max(p[k] for p in pts)
        for p in pts:p[k]=2*(p[k]-lo)/(hi-lo)-1.
    mesh=bpy.data.meshes.new('Rock')
    mesh.from_pydata(pts,[],faces);mesh.update()
    mesh.materials.append(materials[3])
    for p in mesh.polygons:p.use_smooth=True
    obj=bpy.data.objects.new('Schist '+str(i+1),mesh)
    scene.collection.objects.link(obj)
    tree=BVHTree.FromPolygons(pts,faces)
    # Frost-darkened joints between neighbouring rocks, later modulated by a
    # triplanar fine fracture and moss map in the real-time material.
    detail=mesh.attributes.new('stone','FLOAT_COLOR','POINT')
    rays=[]
    for j in range(36):
        f=2*(j+.5)/36-1
        rays.append(polar(2.399*j)*sqrt(1-f*f)+up*f)
    for q in mesh.vertices:
        normal=q.normal
        p=q.co+normal*.013
        shade=0.
        for ray in rays:
            v=normal.dot(ray)
            if v<=0:continue
            hit=tree.ray_cast(p,ray,.716)[3]
            if hit is not None:shade+=v*clamp(1.13-hit*1.61)
        oc=max(.174,.93-.084*shade)*(.577+.45*clamp(q.co.z+.76))
        detail.data[q.index].color=(3.,oc,layers[q.index],(q.co.z+1)*.5)
    return obj
def export(obj):
    m=obj.data
    m.calc_loop_triangles()
    n=len(m.vertices)
    v=np.empty((n,12),np.float32)
    for i,pt in enumerate(m.vertices):
        v[i,:3]=pt.co.x,pt.co.z,-pt.co.y
        v[i,3:6]=pt.normal.x,pt.normal.z,-pt.normal.y
    if m.uv_layers:
        for l in m.loops:v[l.vertex_index,6:8]=m.uv_layers[0].data[l.index].uv[:]
        attr=np.empty(n*4,dtype=np.float32)
        m.attributes['habitat'].data.foreach_get('color',attr)
        v[:,8:]=attr.reshape(n,4)
        # Reconnect normals across the UV seams on trunks and their side limbs.
        ends={}
        for i in range(n):
            if v[i,8]>1.5 or v[i,6] not in (0.,1.):continue
            key=tuple(np.round(v[i,:3],4))
            if key in ends:
                k=ends.pop(key)
                d=v[i,3:6]+v[k,3:6]
                v[k,3:6]=v[i,3:6]=d/max(.01,np.linalg.norm(d))
            else:ends[key]=i
        # A soft ellipsoid per fork gives the two sprays coherent lighting,
        # independent of which face of an individual leaf meets the camera.
        j=0
        while j<n:
            if v[j,8]<1.9:
                j+=1
                continue
            assert v[j+2,11]>.66 and v[j+3,11]>.66
            base=(v[j,:3]+v[j+1,:3])*.5
            top=(v[j+2,:3]+v[j+3,:3])*.5
            d=top-base
            axis=d/max(.01,np.linalg.norm(d))
            for k in range(j,j+4):
                pt=v[k,:3]
                offset=pt-(base if k<j+2 else top)
                branch=np.array([.173*pt[0],.066*(pt[1]-6.23),.173*pt[2]])
                normal=branch+axis*(.263 if k<j+2 else .794)+offset*.584+[0,.244,0]
                v[k,3:6]=normal/max(.01,np.linalg.norm(normal))
            j+=4
    else:
        v[:,6:8]=0
        attr=np.empty(n*4,dtype=np.float32)
        m.attributes['stone'].data.foreach_get('color',attr)
        v[:,8:]=attr.reshape(n,4)
    idx=np.empty(len(m.loop_triangles)*3,np.uint32)
    m.loop_triangles.foreach_get('vertices',idx)
    assert np.isfinite(v).all() and n<65536
    print(obj.name,n,len(idx)//3,flush=True)
    return struct.pack('<II',n,len(idx))+v.tobytes()+idx.tobytes()
models=[oak(i) for i in range(3)]+[fir(),fir(True)]+[rock(i) for i in range(6)]
archive=ROOT/'public'/'models'/'pass.bin'
chunks=[export(ob) for ob in models]
if archive.exists():
    # Ivy is pinned to individual faces. Refuse even a reordering of the
    # original guides, and preserve the original bytes on a tree-only build.
    previous=archive.read_bytes()
    offset=0
    for i in range(5):
        n,k=struct.unpack_from('<II',previous,offset)
        if '--wood-only' in sys.argv:
            # Trunk maintenance cannot invalidate the Rami attachment survey
            # or change a leaf, including its material, normal and wind mask.
            assert (n,k)==struct.unpack_from('<II',chunks[i],0)
            old=np.frombuffer(previous,'<f4',count=12*n,offset=offset+8).reshape(n,12)
            new=np.frombuffer(chunks[i],'<f4',count=12*n,offset=8).reshape(n,12)
            assert np.array_equal(old[:,8],new[:,8])
            assert np.array_equal(old[old[:,8]>1.5],new[new[:,8]>1.5])
        offset+=8+n*48+k*4
    guide=previous[offset:]
    assert b''.join(chunks[5:])==guide, 'The six cliff guides must stay identical'
    chunks[5:]=[guide]
archive.write_bytes(b''.join(chunks))
for i,ob in enumerate(models):
    if i<5:ob.location.x=14*(i-2)
    else:ob.location=(5*(i-7.5),-10,1)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        v=area.spaces.active
        v.region_3d.view_distance=46
        v.region_3d.view_location=(0,0,6)
        v.region_3d.view_rotation=mathutils.Euler((1.48,0,.21),'XYZ').to_quaternion()
        v.shading.color_type='TEXTURE'
        v.overlay.show_overlays=False
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'Passo.blend'),compress=True)
