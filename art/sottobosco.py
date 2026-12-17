"""Sottobosco. Three metre-scale roadside plants for the wooded valley.

Run with Blender in background mode. The script creates three editable
specimens with point colour, blade-coordinate UVs, tissue classes and
vertex groups for the individual fronds, stems and panicles. All geometry
is exported from the Blender meshes, including normals. No texture atlas.
"""
from pathlib import Path
from math import cos, sin, tau, pi, sqrt
from random import Random
import struct
import bpy
from mathutils import Vector as V

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.name = 'Sottobosco · the stream bank'
scene.unit_settings.system = 'METRIC'
scene.unit_settings.length_unit = 'METERS'
z = V((0, 0, 1))
tau_g = pi*(3-sqrt(5))

def ray(a):
    return V((cos(a), sin(a), 0))

def tint(rgb, brightness=1):
    return tuple(min(1., v*brightness) for v in rgb)

def light(value):
    return min(255, max(0, round(value*255)))

def snorm(value):
    return min(127, max(-127, round(value*127)))

# Distinct materials keep the specimens legible for editing. Blender's
# attribute preview can also show the per-leaf pigment used in the game.
swatches = [
    ('Bark · thorn', (.23, .153, .08)),
    ('Stipe · rachis', (.358, .414, .108)),
    ('Pinna · chlorophyll', (.243, .362, .091)),
    ('Leaf · bramble', (.212, .305, .108)),
    ('Blade · willowherb', (.309, .368, .085)),
    ('Petal · raceme', (.791, .351, .555)),
    ('Anther · pollen', (.856, .629, .215)),
]
mats=[]
for name, tone in swatches:
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*(x**1.55 for x in tone),1.)
    mat.roughness=.74
    mats.append(mat)


class Plant:
    def __init__(self, name):
        self.name=name
        self.v=[]
        self.tone=[]
        self.kind=[]
        self.faces=[]
        self.rib=[]
        self.groups={}
        self.section('Stock')

    def at(self, p, color, kind, u=0., v=0.):
        k=len(self.v)
        self.v.append(p)
        self.tone.append(color)
        self.kind.append(kind)
        self.groups[self.name_group].append(k)
        self.rib.append((u,v))
        return k

    def section(self, name):
        self.name_group=name
        self.groups[name]=[]

    def tri(self, a, b, c):
        self.faces.append((a,b,c))

    def cane(self, path, size, kind, color):
        """Tapered round stem with its section transported along the branch."""
        cross=None
        for i,p in enumerate(path):
            v=(path[min(len(path)-1,i+1)]-path[max(0,i-1)]).normalized()
            if cross is None:
                cross=v.orthogonal()
            cross=(cross-cross.dot(v)*v).normalized()
            up=v.cross(cross)
            f=i/(len(path)-1)
            r=size*(1.-.84*f)
            for k in range(3):
                a=tau*k/3
                q=p+(cos(a)*cross+sin(a)*up)*r
                hue=tint(color,(.568+.56*f)*(.81,.985,1.187)[k])
                j=self.at(q,hue,kind,0,f)
                if i:
                    d=1 if k!=2 else -2
                    self.tri(j-3,j+d-3,j+d)
                    self.tri(j-3,j+d,j)

    def edge(self, path, normals, widths, kind, color):
        """A narrow, turning strip. Attach both ends under a blade or bud."""
        for i,p in enumerate(path):
            f=i/(len(path)-1)
            for sign in (-1,1):
                k=self.at(p+normals[i]*(sign*widths[i]),tint(color,.426+.59*f+sign*.063),kind,sign,f)
            if i:
                self.tri(k-3,k-1,k)
                self.tri(k-3,k,k-2)

    def export(self, location, profile=False):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v,[],self.faces)
        mesh.update()
        assert not mesh.validate(), 'Invalid topology'
        for m in mats:
            mesh.materials.append(m)
        for t in mesh.polygons:
            t.use_smooth=True
            t.material_index=self.kind[t.vertices[0]]
            assert t.area>2e-8, (self.name,t.index,t.area)
            assert all(self.kind[v]==t.material_index for v in t.vertices)
        color=mesh.color_attributes.new('Pigment','FLOAT_COLOR','POINT')
        for d,c in zip(color.data,self.tone):
            d.color=(*(x**1.55 for x in c),1.)
        uv=mesh.uv_layers.new(name='Venation')
        for loop in mesh.loops:
            uv.data[loop.index].uv=self.rib[loop.vertex_index]
        tissue=mesh.attributes.new('Tissue','INT','POINT')
        for d,k in zip(tissue.data,self.kind):
            d.value=k
        obj=bpy.data.objects.new(self.name,mesh)
        scene.collection.objects.link(obj)
        obj.location=location
        for name,ids in self.groups.items():
            if ids:
                obj.vertex_groups.new(name=name).add(ids,1.,'REPLACE')
        obj['Authoring']='Plant origin at the crown. The game places the root in the survey triangle.'
        obj['Venation']='U runs across the lamina, V follows the midrib from petiole to tip.'
        obj['Pigment']='Cell tones kept in the point domain. The game decodes with a 1/1.55 exponent.'
        obj['Game specimen']=not profile
        if profile:
            return obj
        if 3 in self.kind:
            master=toothed_rovo(self).export(location,profile=True)
            master['Support cage']=obj
            obj['Profile']='Folded cage. Toothed margins follow the Venation coordinates at runtime.'
            obj.hide_set(True)
            obj.hide_render=True
        # Read back Blender mesh data. A 16-byte vertex carries millimetre
        # detail, smoothly interpolated normals, two midrib coordinates,
        # colour and tissue type.
        face_corner={l.vertex_index:l.index for l in mesh.loops}
        out=bytearray(struct.pack('<HH',len(mesh.vertices),len(mesh.polygons)))
        color=mesh.color_attributes['Pigment']
        tissue=mesh.attributes['Tissue']
        uv=mesh.uv_layers['Venation']
        for v in mesh.vertices:
            p,n,i=v.co,v.normal,v.index
            assert n.length>.99
            assert max(abs(x) for x in p)<1.9
            u,v=uv.data[face_corner[i]].uv
            fields=[round(16000*x) for x in (p.x,p.z,-p.y)]
            fields+=[snorm(x) for x in (n.x,n.z,-n.y,u,v)]
            fields+=[light(x**(1/1.55)) for x in color.data[i].color[:3]]
            fields+=[tissue.data[i].value,0]
            out+=struct.pack('<3h5b5B',*fields)
        for t in mesh.polygons:
            out+=struct.pack('<3H',*t.vertices)
        radius=max(p.xy.length for p in self.v)
        top=max(p.z for p in self.v)
        print(self.name,len(mesh.vertices),'points,',len(mesh.polygons),'triangles, radius',round(radius,4),'height',round(top,4))
        return out


def toothed_rovo(support):
    """Interpolate the visible bramble from the points of its folded cage.

    The three supporting triangles are wide enough to enclose a sawtooth
    profile, reconstructed per-fragment from the same UV rule in game.
    Keep the individual canes editable in both objects.
    """
    leaf=Plant('02     Rovo · toothed leaflets')
    root_to_section={i:section for section,ids in support.groups.items() for i in ids}
    stem={}
    for i,kind in enumerate(support.kind):
        if root_to_section[i]!=leaf.name_group:
            leaf.section(root_to_section[i])
        if kind!=3:
            stem[i]=leaf.at(support.v[i],support.tone[i],kind,*support.rib[i])
        elif support.rib[i]==(0.,0.):
            def sample(x,t):
                for j in (1,2,3):
                    a=i+j
                    b=a+1
                    ax,ay=support.rib[a]
                    bx,by=support.rib[b]
                    det=ax*by-ay*bx
                    u=(x*by-t*bx)/det
                    v=(ax*t-x*ay)/det
                    w=1-u-v
                    if min(u,v,w)<-1e-6:
                        continue
                    p=support.v[i]*w+support.v[a]*u+support.v[b]*v
                    color=tuple(support.tone[i][k]*w+support.tone[a][k]*u+support.tone[b][k]*v for k in range(3))
                    return leaf.at(p,tint(color,1.123 if not x else 1.),3,x,t)
                raise ValueError(f'Outside support cage at ({x}, {t})')
            root=sample(0.,0.)
            row=None
            # Each tooth rises gradually from its base, then turns
            # sharply inwards. Match the formula in sottobosco.js.
            times=[(j+.74)/11 for j in range(11)]+[j/11 for j in range(1,11)]
            for t in sorted(times):
                cycle=t*11%1
                tooth=min(1.,cycle/.74,(1.-cycle)/.26)
                arc=min(3.43*t,sqrt(4.*t*(1.-t))*(.826-.135*t))
                edge=arc*(.882+.118*tooth)
                next_row=[sample(x,t) for x in (-edge,0.,edge)]
                for c in range(2):
                    if row is None:
                        leaf.tri(root,next_row[c],next_row[c+1])
                    else:
                        leaf.tri(row[c],next_row[c],row[c+1])
                        leaf.tri(next_row[c],next_row[c+1],row[c+1])
                row=next_row
            tip=sample(0.,1.)
            leaf.tri(row[0],tip,row[1])
            leaf.tri(row[1],tip,row[2])
    for a,b,c in support.faces:
        if a in stem:
            leaf.tri(stem[a],stem[b],stem[c])
    return leaf


def felce():
    """A sword fern, lower fronds falling under their own weight."""
    u=Random(4012).uniform
    f=Plant('01     Felce · sword fern')
    for j in range(7):
        f.section('Frond %02d' % (j+1))
        a=j*tau_g+u(-.14,.14)
        radial=ray(a)
        side=ray(a+pi/2)
        reach=u(.747,.837)-.069*j
        height=.648+.058*j+u(-.09,.05)
        fall=(1.-j/9.)*.447
        twist=u(-.47,.41)
        bias=u(-.09,.095)
        points=[];spans=[]
        bright=u(.854,1.144)*(.83+.039*j)
        # The basal stipe runs almost erect, then the rachis curls
        # outwards. Older lower pinnae turn down toward the duff.
        for i in range(10):
            t=0 if i==0 else .222+(i-1)*.778/8
            x=.021 + reach*(.342*t+.658*t*t)
            h=-.054+height*(1.341*t-.287*t*t)-fall*t**3
            p=radial*x+side*(bias*t*t)+z*h
            rot=twist*t+.105*sin(6.*t+a)
            cross=(side*cos(rot)+z*sin(rot)).normalized()
            spans.append(cross)
            points.append(p)
        f.edge(points,spans,[.009*(1.13-.84*i/9) for i in range(10)],1,(.47,.465,.156))
        for i in range(1,9):
            t=(i-1)/8
            axis=(points[i+1]-points[i-1]).normalized()
            cross=spans[i]
            n=axis.cross(cross).normalized()
            pair=(.172-.031*j/6)*(.867+.269*sin(1.41*pi*t)-.287*t)
            for sign in (-1,1):
                p=points[i].lerp(points[i+1],.142 if sign<0 else 0.)
                span=pair*u(.882,1.157)
                w=span*u(.143,.208)
                d=(cross*(sign*(.877-.326*t))+axis*(.39+.233*t)).normalized()
                forward=n.cross(d)
                stem=tint((.329,.431,.091),u(.798,1.163)*bright*(.796+t*.376))
                tip=p+d*span+n*span*u(-.293,.161)
                k=f.at(p,tint(stem,.604),2,0,0)
                f.at(p.lerp(tip,.276)-forward*w-n*(w*.264),tint(stem,.917),2,-1,.276)
                f.at(tip,tint(stem,1.239),2,0,1)
                f.at(p.lerp(tip,.467)+forward*w+n*(w*.041),tint(stem,1.016),2,1,.467)
                f.tri(k,k+1,k+2)
                f.tri(k,k+2,k+3)
        # Folded tip tapers into the final pair.
        end=points[-1]
        k=f.at(points[-2]-spans[-2]*.019,(.26,.39,.117),2,-1,0)
        f.at(end+(end-points[-2])*.319,(.423,.524,.153),2,0,1)
        f.at(points[-2]+spans[-2]*.021,(.273,.417,.14),2,1,0)
        f.tri(k,k+1,k+2)
    # A crosier rises vertically from the shadow at the base.
    f.section('Crosier')
    stem=[V((0.,.019,-.053)),V((-.044,-.033,.31))]
    for j in range(12):
        t=j/11
        radius=.064-.055*t
        a=-pi+tau*t*1.21
        stem.append(V((.011+radius*cos(a),-.068,.682-radius*sin(a))))
    f.edge(stem,[V((0,1,0))]*len(stem),[.0115]*len(stem),1,(.555,.557,.218))
    return f.export((-1.77,0,0))


def rovo():
    """Arching bramble canes with three folded leaflets per petiole.

    Each leaflet is supported by three bent triangles. The full toothed
    profile is retained for editing in Blender and reconstructed from
    the two venation coordinates at game resolution.
    """
    u=Random(11971).uniform
    g=Plant('02     Rovo · bramble')
    for j in range(6):
        g.section('Cane %02d' % (j+1))
        a=tau_g*j+u(-.128,.128)
        d=ray(a)
        right=ray(a-pi/2)
        reach=u(.639,.728)-.058*j
        ht=u(.547,.636)+.062*j
        fade=u(.834,1.128)
        slope=u(-.141,.186)
        path=[d*.044-z*.073,
              d*(reach*.337)+right*slope+z*(ht*.708),
              d*reach+z*(ht*(1.0-u(.027,.124)))]
        g.cane(path,.009,0,(.347,.241,.117))
        for h,hand in enumerate((-1,1,-1,1,0)):
            if h<2:q=path[0].lerp(path[1],.746+.238*h)
            else:q=path[1].lerp(path[2],(.391,.689,1)[h-2])
            turn=a+hand*u(.943,1.537)
            lift=u(-.16,.52)
            scale=u(.138,.213)
            blade_green=(.264,.366,.112) if j%2 else (.322,.394,.153)
            hue=tint(blade_green,u(.819,1.111)*(.763+.072*h)*fade)
            for s in (-1,0,1):
                yaw=turn+s*u(.711,1.179)
                v=(ray(yaw)+z*(lift+u(-.217,.312))).normalized()
                twist=u(-.919,.773)
                cross=ray(yaw+pi/2)
                side=cross*cos(twist)+v.cross(cross)*sin(twist)
                n=v.cross(side)
                size=scale*(1. if not s else u(.699,.89))
                wid=size*u(.363,.512)
                arc=u(-.471,-.086)
                bend=u(-.137,.128)
                ink=tint(hue,u(.841,1.151))
                k=len(g.v)
                # The proximal shoulder and the curled distal pair are
                # intentionally off-plane. The narrow tip follows gravity.
                for t,r,b,l in ((0.,0.,0.,.616),(.26,-1.,-.366,.941),
                                (1.,-.61,-.312,1.218),(1.,.61,.063,1.129),
                                (.26,1.,-.207,.863)):
                    p=q+v*(t*size)+side*(r*wid+bend*size*t*t)+n*(b*wid+arc*size*t*t)
                    g.at(p,tint(ink,l),3,r,t)
                for i in range(1,4):
                    g.tri(k,k+i,k+i+1)
    return g.export((0,.085,0))


def epilobio():
    """Rushy basal leaves, narrow stem leaves and a tapering raceme."""
    u=Random(72).uniform
    w=Plant('03     Epilobio · willowherb')
    for j in range(19):
        w.section('Sword %02d' % (j+1))
        a=tau_g*j+u(-.161,.161)
        d=ray(a)
        side=ray(a+pi/2)
        height=u(.276,.419)+j*.014
        run=u(.316,.473)-j*.015
        droop=u(.22,.91)*(1.-j/18)
        twist=u(-.867,.632)
        root=d*u(.005,.046)-z*.057
        lightness=u(.761,1.173)
        ink=tint((.366,.419,.103) if j%7 else (.514,.429,.169),lightness)
        width=u(.009,.028)
        for t,scale in ((0,.418),(.401,1),(.723,.731)):
            p=root+z*(height*(1.281*t-droop*t**3))+d*(run*(.149*t+.851*t*t))
            normal=side*cos(t*twist)+(z-d).normalized()*sin(t*twist)
            for s in (-1,1):
                k=w.at(p+normal*(width*s*scale),tint(ink,.329+.739*t+.168*s),4,s,t)
            if t:
                w.tri(k-3,k-1,k)
                w.tri(k-3,k,k-2)
        p=root+z*(height*(1.281-droop))+d*run
        w.at(p,tint(ink,1.117),4,0,1)
        w.tri(k-1,k+1,k)
    for j in range(3):
        w.section('Inflorescence %02d' % (j+1))
        d=ray(j*tau_g)
        height=.685+j*.188
        extent=(.221,.193,.153)[j]
        stem=[d*.023-z*.054,d*(extent*.85)+z*(height*.516),d*extent+z*height]
        w.cane(stem,.008,1,(.472,.387,.144))
        for i in range(8):
            f=.14+.564*i/7
            p=stem[0].lerp(stem[1],2*f) if f<.5 else stem[1].lerp(stem[2],f*2-1.)
            a=i*tau_g+j
            tip=p+ray(a)*u(.081,.143)+z*u(.006,.126)
            side=ray(a+pi/2)
            v=(.309,.379,.109)
            k=w.at(p,tint(v,.695),4,0,0)
            w.at(p.lerp(tip,.312)-side*.021,tint(v,.889),4,-.79,.312)
            w.at(tip,tint(v,1.221),4,0,1)
            w.at(p.lerp(tip,.369)+side*.023,v,4,.81,.369)
            w.tri(k,k+1,k+2)
            w.tri(k,k+2,k+3)
        for i in range(6):
            p=stem[2].lerp(stem[1],.54*(1.-i/5.))
            a=i*tau_g+j*1.181
            axis=ray(a)
            side=ray(a+pi/2)
            center=p+axis*.029+z*.017
            size=u(.039,.051)*(1-.105*i)
            # Tiny sepals form a golden throat and tether each flower
            # to its supporting stem. The open corollas turn skyward.
            k=w.at(p,(.401,.314,.11),6)
            w.at(center-side*size*.293,(.856,.586,.182),6)
            w.at(center+side*size*.292,(.952,.811,.407),6)
            w.at(center+(axis+z)*.013,(.991,.918,.623),6)
            w.tri(k,k+1,k+2)
            w.tri(k+1,k+2,k+3)
            for b in range(4):
                angle=pi*.5*b+u(-.16,.116)
                ac=(z-axis*.32).normalized()
                f=side*sin(angle)+ac*cos(angle)
                r=side*cos(angle)-ac*sin(angle)
                e=center+f*(size*.854)+axis*(size*.391)
                k=w.at(center,(.821,.625,.371),5,0,0)
                w.at(e-r*size*.471,(.883,.821,.817),5,-1,1)
                w.at(e+r*size*.467,(.994,.945,.918),5,1,1)
                w.tri(k,k+1,k+2)
    return w.export((1.62,0,0))


archive=b'SOT1'+felce()+rovo()+epilobio()
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        view=area.spaces.active
        view.region_3d.view_distance=5.24
        view.region_3d.view_location=(-.189,0.,.516)
        view.region_3d.view_rotation=V((0.,4.,-1.339)).to_track_quat('-Z','Y')
        view.shading.color_type='VERTEX'
        view.overlay.show_overlays=False
bpy.ops.wm.save_as_mainfile(filepath=str(root/'art/Sottobosco.blend'),compress=True)
dest=root/'public/models/sottobosco.bin'
draft=dest.with_suffix('.partial')
draft.write_bytes(archive)
draft.replace(dest)
print(f'Exported {len(archive)} bytes to {dest}')

