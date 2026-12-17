"""Build the editable instrument sample after packing all four game meshes.

The instrument lettering uses editable Bézier splines from the game's original
Officina drawings. Every face reads commands captured by tools/cockpit-layout.mjs
from the same telemetry, route and graduation code as the running game.
"""
import bmesh
import hashlib
import json
import re

_inks={}
_fitted=[]
def layout_source():
    path=ROOT/'temp'/'cockpit-layout.json'
    hint='Run node tools/cockpit-layout.mjs to prepare the current instrument sample.'
    assert path.is_file(),hint
    data=json.loads(path.read_text(encoding='utf-8'))
    assert data['version']==2 and len(data['cars'])==3 and len(data['tiles'])>=53,hint
    source=b''.join((ROOT/'src'/name).read_bytes() for name in ('cockpit-dials.js','instrument-type.js'))
    assert data['digest']==hashlib.sha256(source).hexdigest(),hint
    return data

def ink(tone):
    if tone not in _inks:
        m=bpy.data.materials.new('Dial enamel | %06X'%tone)
        m.diffuse_color=color_rgba(tone)
        if bpy.app.version<(5,0,0):m.use_nodes=True
        bs=m.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value=m.diffuse_color
        bs.inputs['Roughness'].default_value=.384
        bs.inputs['Emission Color'].default_value=m.diffuse_color
        bs.inputs['Emission Strength'].default_value=.72
        _inks[tone]=m
    return _inks[tone]

def face_frame(me,uv,center,edges,span):
    # Recover physical axes from two non-collinear spokes in each UV fan.
    p=me.vertices[center].co.copy()
    u,v=uv[center]
    a=edges[0]
    du,dv=uv[a][0]-u,uv[a][1]-v
    det=lambda b:du*(uv[b][1]-v)-dv*(uv[b][0]-u)
    b=max(edges,key=lambda i:abs(det(i)))
    d=det(b)
    assert abs(d)>.0001
    A=(me.vertices[a].co-p)*(span/d)
    B=(me.vertices[b].co-p)*(span/d)
    return p,A*(uv[b][1]-v)-B*dv,B*du-A*(uv[b][0]-u)

# Simple icon equivalents for control pictograms outside Bfont's repertoire.
icons={'↔':'<>','◒':'O','◉':'O','≡':'=','‹':'<','›':'>','◈':'<>','◖':'D',
       '◁':'<','−':'-','–':'-','◌':'O','△':'/\\','▰':'=','◴':'O'}

_type_paths={}
_type_layer={}
_type_samples=[]

def read_type_paths(family,drawings):
    """Rebuild the M/L/C/Z drawing tables emitted by the game."""
    paths=_type_paths[family]={}
    for key,(width,commands) in drawings.items():
        contours=[]
        it=iter(re.findall(r'[MLCZ]|-?(?:\d+(?:\.\d*)?|\.\d+)',commands))
        def point():return (float(next(it)),float(next(it)))
        for command in it:
            if command=='M':
                contour=[point(),[],False]
                contours.append(contour)
                previous=contour[0]
                continue
            if command=='Z':
                contour[2]=True
                if previous==contour[0]:continue
            if command=='C':
                a,b,end=point(),point(),point()
            else:
                end=point() if command=='L' else contour[0]
                a=tuple(mix(p,q,1/3) for p,q in zip(previous,end))
                b=tuple(mix(p,q,2/3) for p,q in zip(previous,end))
            contour[1].append((a,b,end))
            previous=end
        paths[key]=(width,contours)
    assert set('0123456789').issubset(paths)
    if family=='standard':
        assert set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz %°×').issubset(paths)

def engraved_label(panel,annotation,sx,sy,body,weight,style):
    # A separate, editable layer of actual game outlines, with the nominal
    # FONT copies kept in the source collection for fast authoring changes.
    body=body.replace('−','-').replace('–','-').replace('’',"'")
    if not body.strip():return
    paths=_type_paths[style['family']]
    origin,pitch,shear,stroke=(style[k] for k in ('origin','tracking','shear','stroke'))
    size=panel.X.length*style['width']*sx,panel.Y.length*style['height']*sy
    shape=bpy.data.curves.new('Officina | '+body,'CURVE')
    shape.dimensions='3D'
    shape.twist_mode='Z_UP'
    shape.resolution_u=6
    shape.bevel_depth=stroke*.5
    shape.bevel_resolution=1
    shape.use_fill_caps=True
    shape.materials.append(annotation.data.materials[0])
    def at(p):
        height=50.-p[1]
        return (origin+p[0]+height*shear,height,0.)
    for c in body:
        advance,contours=paths[c] if c in paths else _type_paths['standard'][c]
        for start,segments,closed in contours:
            spline=shape.splines.new('BEZIER')
            n=len(segments)+(0 if closed else 1)
            spline.bezier_points.add(n-1)
            spline.use_cyclic_u=closed
            pts=spline.bezier_points
            for i,pt in enumerate(pts):
                pt.handle_left_type=pt.handle_right_type='FREE'
                here=start if i==0 else segments[i-1][2]
                pt.co=at(here)
                pt.handle_left=at(segments[i-1][1] if i or closed else here)
                pt.handle_right=at(segments[i][0] if i<len(segments) else here)
        origin+=pitch+advance
    ob=bpy.data.objects.new(shape.name,shape)
    _type_layer[panel.coll.name].objects.link(ob)
    ob['label']=body
    ob['cut']=style['family']
    ob['weight']=weight
    ob.parent=panel.parent
    ob.rotation_mode='QUATERNION'
    ob.rotation_quaternion=annotation.rotation_quaternion
    ob.location=annotation.location
    # Flatten the stroke in its own local normal to avoid embossing the
    # glyphs or clipping the needles in front of the instrument glass.
    ob.scale=(size[0],size[1],min(size)*.013)
    annotation.hide_render=True
    _type_samples.append(annotation)

class Enamel:
    def __init__(self,parent,coll):
        self.parent,self.coll=parent,coll
        self.faces=[]
        self.points=[]
        self.indices=[]
        self.colors=[]

    def frame(self,frame,w,h,top):
        self.mid,self.right,self.up=frame
        self.axis=self.right.cross(self.up).normalized()
        self.X=self.right/w
        self.Y=-self.up/h
        self.zero=self.mid-self.right*.5+self.up*.5
        self.w,self.h=w,h
        self.top=top

    def location(self,x,y):
        return self.zero+self.X*x+self.Y*y+self.axis*self.depth

    def path(self,pts,tone):
        # The command stream uses Y down. Reverse clockwise canvas outlines
        # so the resulting face normal points toward the driver's eye.
        area=sum(x*pts[(i+1)%len(pts)][1]-y*pts[(i+1)%len(pts)][0] for i,(x,y) in enumerate(pts))
        if abs(area)<1e-6:return
        base=len(self.points)
        self.points.extend(self.location(x,y) for x,y in pts)
        ids=tuple(range(base,len(self.points)))
        self.faces.append(ids[::-1] if area>0 else ids)
        if tone not in self.colors:self.colors.append(tone)
        self.indices.append(self.colors.index(tone))

    def stroke(self,p,q,width,tone):
        x,y=p
        u,v=q
        dx,dy=u-x,v-y
        d=math.hypot(dx,dy)
        if d<.0005:return
        # Clip navigation segments to the inset glass. Contours extending
        # outside the map never float over the bezel in the editable file.
        x0=229 if self.w==512 and width>0 and max(x,u)>260 and d<14 else 0
        lo,hi=0.,1.
        for a,b in ((-dx,x-x0),(dx,self.w-x),(-dy,y),(dy,self.h-y)):
            if abs(a)<1e-8:
                if b<0:return
            elif a<0:lo=max(lo,b/a)
            else:hi=min(hi,b/a)
        if lo>=hi:return
        u,v=x+dx*hi,y+dy*hi
        x,y=x+dx*lo,y+dy*lo
        rx,ry=-dy*width*.5/d,dx*width*.5/d
        self.path([(x+rx,y+ry),(u+rx,v+ry),(u-rx,v-ry),(x-rx,y-ry)],tone)

    def label(self,tone,x,y,body,sx,sy,align,limit,italic,weight,style):
        body=''.join(icons.get(c,c) for c in body)
        name='Type | '+body
        txt=bpy.data.curves.new(name,'FONT')
        txt.body=body
        txt.align_x=align.upper()
        txt.align_y='CENTER'
        txt.resolution_u=3
        txt.size=1.
        txt.shear=.168 if italic else 0.
        txt.materials.append(ink(tone))
        ob=bpy.data.objects.new(name,txt)
        self.coll.objects.link(ob)
        ob.parent=self.parent
        ob.location=self.location(x,y)
        ob.rotation_mode='QUATERNION'
        ob.rotation_quaternion=Matrix((self.right.normalized(),self.up.normalized(),self.axis)).transposed().to_quaternion()
        ob.scale=(self.X.length*sx*1.07,self.Y.length*sy*1.07,.0001)
        _fitted.append((ob,self.X.length*limit))
        engraved_label(self,ob,sx,sy,body,weight,style)

    def commands(self,cmds,tint=None):
        for i,(tone,width,k,x,y,*args) in enumerate(cmds):
            self.depth=.000061+self.top*(i+1)/len(cmds)
            if tint:tone=tint
            if k=='t':
                self.label(tone,x,y,*args)
                continue
            if k=='b':
                w,h,r=args
                # The actual panel is the backing and has rounded corners.
                if x==0 and y==0 and w==self.w and h==self.h:continue
                if x==0 and h==self.h and self.w==512:r=16
                if r:
                    r=min(r,h*.47,w*.47)
                    pts=[]
                    for j,(a,b) in enumerate([(x+r,y+r),(x+w-r,y+r),(x+w-r,y+h-r),(x+r,y+h-r)]):
                        pts.extend([(a+r*cos(t),b+r*sin(t)) for t in arc(3,(j-2)*pi/2,(j-1)*pi/2)])
                else:pts=[(x,y),(x+w,y),(x+w,y+h),(x,y+h)]
                if width:pts.append(pts[0])
            elif k=='a':
                r,a,b=args
                if abs(a-b)<.00001:continue
                ang=arc(max(8,round(abs(b-a)*(5 if r<24 else 19))),a,b)
                pts=[(x+r*cos(t),y+r*sin(t)) for t in ang]
                if not width and abs(abs(b-a)-tau)<.001:pts.pop()
            else:
                pts=[(x,y)]+list(zip(args[::2],args[1::2]))
                if not width and pts[-1]==pts[0]:pts.pop()
            if width:
                for p,q in zip(pts,pts[1:]):self.stroke(p,q,width,tone)
            else:self.path(pts,tone)

    def panel(self,k,frame,tile,plates,sample):
        self.tile=tile if k==STAMP else 64
        if k==DIALS:
            self.frame(frame,960,360,.00119)
            self.commands(sample['face'])
        elif k==RADIO:
            self.frame(frame,512,256,.00085)
            self.commands(sample['nav'])
        elif k==STAMP:
            self.frame(frame,96,96,.000046)
            self.commands(plates[tile],0xf94a27 if tile==35 else None)
        elif k==LED:
            # Single smoked lens with a continuous, centre-out warning band.
            # Match the onset, width and amber-to-red blend of the live visor.
            self.frame(frame,120,10,.000083)
            rev=sample['rev']
            on=smooth((rev-.555)/.185)
            travel=.108+.856*smooth((rev-.57)/.347)
            shade=smooth((rev-.871)/.066)
            line=[(255,255,41),(161,30,40),(63,7,37)]
            tone=sum(round(mix(dim,mix(a,b,shade),on))<<shift
                     for (a,b,dim),shift in zip(line,(16,8,0)))
            commands=[[0x101419,0,'b',.5,.9,119.,8.2,3.9]]
            if on>.003:
                reach=58*travel
                commands.append([tone,0,'b',60-reach,3.1,2*reach,3.8,1.88])
            self.commands(commands)
        else:
            self.frame(frame,96,96,.00042)
            self.commands(plates[48+k-CHRONO],0xffd69a if k!=CHRONO else 0xf1f6f7)
            a=sample['aux'][k-CHRONO]
            if k==CHRONO:
                t=(a+pi*.5)/60-pi*.5
                self.depth=.00057
                self.stroke((48,48),(48+18*cos(t),48+18*sin(t)),2.2,0xf6f1e9)
            self.depth=.00073
            r=41 if k==CHRONO else 38
            self.stroke((48-6*cos(a),48-6*sin(a)),(48+r*cos(a),48+r*sin(a)),
                        1.26 if k==CHRONO else 1.92,0xf23a1c)
            self.depth=.0009
            self.path([(48+4*cos(t),48+4*sin(t)) for t in arc(20)[:-1]],0xc4a36f)
            self.depth=.001
            self.path([(48+2*cos(t),48+2*sin(t)) for t in arc(16)[:-1]],0x13181b)

    def finish(self):
        if not self.faces:return
        me=bpy.data.meshes.new('Scale | '+self.parent.name)
        me.from_pydata(self.points,[],self.faces)
        for tone in self.colors:me.materials.append(ink(tone))
        me.polygons.foreach_set('material_index',self.indices)
        me.uv_layers.new(name='Layout')
        me.update()
        ob=bpy.data.objects.new(me.name,me)
        self.coll.objects.link(ob)
        ob.parent=self.parent

def pose_needle(me,verts,role,index,sample):
    a=sample['angles'][role-3]
    x=((151,-151,-386,386) if index==2 else (0,-300,300,0))[role-3]/2400
    center=V((-.345+x,.583,.8 if index==2 else .812))
    up=V((0,sin(.348),cos(.348)))
    for i in verts:
        p=me.vertices[i]
        delta=p.co-center
        u,v=delta.x,delta.dot(up)
        p.co+=V((cos(a)*u+sin(a)*v-u,0,0))+up*(-sin(a)*u+cos(a)*v-v)

def studio_instruments(data):
    for family,drawings in data['glyphs'].items():read_type_paths(family,drawings)
    for index,group in enumerate(store):
        sample=data['cars'][index]
        coll=bpy.data.collections.new('Instruments | '+NAMES[index])
        bpy.data.collections[NAMES[index]].children.link(coll)
        vector=bpy.data.collections.new('Officina | '+NAMES[index])
        coll.children.link(vector)
        _type_layer[coll.name]=vector
        coll['sample_kmh']=sample['speed']
        coll['sample_rpm']=sample['rpm']
        coll['sample_gear']=sample['gear']
        for ob,palette,kind,uv,labels in group:
            ids={DIALS,RADIO,LED,CHRONO,PRESSURE,VOLT,STAMP}
            if ids.isdisjoint(palette):continue
            me=ob.data
            paint=Enamel(ob,coll)
            fans={}
            needles={}
            remove=set()
            for face in me.polygons:
                k=palette[face.material_index]
                role=labels[face.index][0]
                if 3<=role<=6:needles.setdefault(role,set()).update(face.vertices)
                if k not in ids:continue
                if k==STAMP:remove.update(face.vertices)
                center,a,b=face.vertices
                fans.setdefault((k,center),[]).append(a)
            for role,verts in needles.items():pose_needle(me,verts,role,index,sample)
            for (k,c),edges in fans.items():
                slot=int(uv[c][0]*8)+8*(7-int(uv[c][1]*8)) if k==STAMP else 0
                frame=face_frame(me,uv,c,edges,.125 if k==STAMP else 1.)
                paint.panel(k,frame,slot,data['tiles'],sample)
            if remove:
                # In the game the mask discards the transparent part of
                # these faces. In the studio only the raised letters remain.
                bm=bmesh.new()
                bm.from_mesh(me)
                bm.verts.ensure_lookup_table()
                bmesh.ops.delete(bm,geom=[bm.verts[i] for i in remove],context='VERTS')
                bm.to_mesh(me)
                bm.free()
                me.update()
            paint.finish()
    bpy.context.view_layer.update()
    for ob,limit in _fitted:
        extent=max(v[0] for v in ob.bound_box)-min(v[0] for v in ob.bound_box)
        if extent>0:ob.scale.x=min(ob.scale.x,limit/extent)
    for ob in _type_samples:ob.hide_set(True)
    print('Editable studio instrument labels',len(_fitted),'vector labels',len(_type_samples),
          'enamel colors',len(_inks),flush=True)
