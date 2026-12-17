"""Editable studio finish for Cockpits.blend, independent of the runtime shader."""
studio_materials={}

def color_rgba(tone):
    return tuple((((tone>>x)&255)/255)**2.2 for x in (16,8,0))+(1.,)

def studio_finish(k,index):
    if PREVIEW: return mats[k]
    if (k,index) in studio_materials:return studio_materials[k,index]
    title,color=swatches[k]
    classic=index==2
    ext=(0x737b85,0xb51e17,0x14514e)[index]
    overrides={PAINT:ext,BRUSHED:0x858787,GLINT:0xaba9a4,ALLOY:0xa69f94,
               TITANIUM:0x4c5051,BRASS:0xa48b62,OXBLOOD:0x7d201a,SUEDE:0x26272b,
               DIALS:(0x080b10,0x0b1014,0x0d0e0e)[index],
               RADIO:(0x1b2b30,0x141c21,0x181512)[index],LED:0x090c0e}
    if classic:
        overrides.update({HIDE:0x522d1b,DASH:0x9d613c,GLOVE:0x793c25,
                          GAUNTLET:0x572d1c,GLOVE_PAD:0x6a3820,
                          GLOVES_WELT:0x492417})
    if index==1:
        overrides.update({LIGHT_GUIDE:0x8e4828,SUEDE:0x23252a,GLOVES_WELT:0x171719})
    color=overrides.get(k,color)
    m=bpy.data.materials.new(NAMES[index]+' | '+title)
    m.diffuse_color=color_rgba(color)
    m.roughness=mats[k].roughness
    m.metallic=mats[k].metallic
    if bpy.app.version<(5,0,0):m.use_nodes=True
    nodes=m.node_tree.nodes
    links=m.node_tree.links
    bs=nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=m.diffuse_color
    bs.inputs['Roughness'].default_value=m.roughness
    bs.inputs['Metallic'].default_value=m.metallic
    out=nodes.get('Material Output')
    out.location.x=680
    if k in (LIGHT_GUIDE,PORCELAIN,NEEDLE):
        bs.inputs['Emission Color'].default_value=m.diffuse_color
        bs.inputs['Emission Strength'].default_value=.32 if k==LIGHT_GUIDE else .715
    def add(name,x,y):
        node=nodes.new(name)
        node.location.x=x
        node.location.y=y
        return node
    def mask(value):
        clear=add('ShaderNodeBsdfTransparent',50,-260)
        mix=add('ShaderNodeMixShader',357,126)
        mix.inputs[0].default_value=value
        links.new(clear.outputs[0],mix.inputs[1])
        links.new(bs.outputs[0],mix.inputs[2])
        links.new(mix.outputs[0],out.inputs['Surface'])
    def coordinates(scale):
        tex=add('ShaderNodeTexCoord',-1264,-380)
        size=add('ShaderNodeVectorMath',-1064,-380)
        size.operation='MULTIPLY'
        size.inputs[1].default_value=scale
        links.new(tex.outputs['Object'],size.inputs[0])
        return size.outputs[0]
    def noise(field,detail,distort=0.):
        n=add('ShaderNodeTexNoise',-824,-348)
        n.inputs['Scale'].default_value=1.
        n.inputs['Detail'].default_value=detail
        n.inputs['Roughness'].default_value=.562
        n.inputs['Distortion'].default_value=distort
        links.new(field,n.inputs['Vector'])
        return n.outputs['Fac']
    def selection(field,low,high,x=-488,y=-196):
        ramp=add('ShaderNodeValToRGB',x,y)
        a,b=ramp.color_ramp.elements
        a.position=.243
        b.position=.779
        a.color=color_rgba(low)
        b.color=color_rgba(high)
        links.new(field,ramp.inputs['Fac'])
        links.new(ramp.outputs['Color'],bs.inputs['Base Color'])
    def relief(field,strength,amount):
        node=add('ShaderNodeBump',-319,-459)
        node.inputs['Strength'].default_value=strength
        node.inputs['Distance'].default_value=amount
        links.new(field,node.inputs['Height'])
        links.new(node.outputs['Normal'],bs.inputs['Normal'])
    if k in (HIDE,TANNED,DASH,GLOVE,GAUNTLET,GLOVE_PAD,HEADLINER,NUBUCK,FABRIC,PAD,SADDLE,SUEDE,WELT,GLOVES_WELT,GRAIN,RIM_HIDE):
        # Variation stays at physical scale across the three interiors.
        soft=k in (GAUNTLET,HEADLINER,NUBUCK,FABRIC,SUEDE)
        scale=1286. if soft else 619. if k in (GRAIN,RIM_HIDE,GLOVE,GLOVE_PAD) else 502.
        p=coordinates((scale,scale,scale))
        if soft:
            relief(noise(p,2.4),.183,.000085)
            bs.inputs['Sheen Weight'].default_value=.213
            bs.inputs['Roughness'].default_value=.789
        else:
            pores=add('ShaderNodeTexVoronoi',-816,-359)
            pores.feature='DISTANCE_TO_EDGE'
            pores.inputs['Scale'].default_value=1.
            links.new(p,pores.inputs['Vector'])
            relief(pores.outputs['Distance'],.213,.000152)
            bs.inputs['Coat Weight'].default_value=.126 if k!=RIM_HIDE else .263
            bs.inputs['Coat Roughness'].default_value=.418
            bs.inputs['Roughness'].default_value=.503 if k!=RIM_HIDE else .368
    elif k in (VENEER,BURL):
        # Under a thin clear coat the stretched fibres run along the wood,
        # turning forward on the doors and steeply up the console ramp.
        field=noise(coordinates((2.61,4.87,61.2)),3.48,.276)
        selection(field,0x522917 if classic else 0x271815,0x955632 if classic else 0x5c3726)
        relief(field,.071,.000079)
        bs.inputs['Coat Weight'].default_value=.602
        bs.inputs['Coat Roughness'].default_value=.159
        bs.inputs['Roughness'].default_value=.371
    elif k in (ALLOY,BRUSHED,GLINT,TITANIUM,BRASS,KNURL,INOX):
        field=noise(coordinates((21.1,1873.,1616.)),1.6)
        relief(field,.067,.000028)
        if 'Anisotropic IOR Level' in bs.inputs:
            bs.inputs['Anisotropic IOR Level'].default_value=.308
        bs.inputs['Metallic'].default_value=.91
        bs.inputs['Roughness'].default_value=.368 if k in (BRUSHED,ALLOY,TITANIUM,KNURL) else .273
    elif k in (PIANO,PAINT,LOGO,CARBON,BLACK_ICE,VERDE,OXBLOOD,CERAMIC):
        bs.inputs['Coat Weight'].default_value=.537
        bs.inputs['Coat Roughness'].default_value=.142
        if k==CARBON:
            # Fine bias plies under a resin top layer.
            xyz=coordinates((519.,519.,519.))
            weave=add('ShaderNodeTexChecker',-840,-349)
            links.new(xyz,weave.inputs['Vector'])
            weave.inputs['Scale'].default_value=1.
            selection(weave.outputs['Fac'],0x181a1b,0x1f2225)
            bs.inputs['Roughness'].default_value=.365
    elif k in (SIDE,REAR):
        bs.inputs['Metallic'].default_value=1
        bs.inputs['Base Color'].default_value=(.82,.886,.927,1)
        bs.inputs['Roughness'].default_value=.016
    elif k in (SCREEN,GLASS,CLEAR):
        mask(value=.064 if k==GLASS else .034)
        m.diffuse_color=(*m.diffuse_color[:3],.06)
    elif k in (DIALS,RADIO,CHRONO,PRESSURE,VOLT):
        bs.inputs['Emission Color'].default_value=m.diffuse_color
        bs.inputs['Emission Strength'].default_value=.58
        bs.inputs['Roughness'].default_value=.265
    studio_materials[k,index]=m
    return m

def studio_lighting():
    sc.world=bpy.data.worlds.new('Sera • overcast studio')
    if bpy.app.version<(5,0,0):sc.world.use_nodes=True
    bg=sc.world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value=(.508,.65,.771,1)
    bg.inputs['Strength'].default_value=.6
    sc.render.engine='CYCLES'
    sc.cycles.samples=16
    sc.cycles.use_denoising=True
    sc.render.threads_mode='FIXED'
    sc.render.threads=1
    rig=bpy.data.collections.new('Lighting | studio')
    sc.collection.children.link(rig)
    for i,name in enumerate(NAMES):
        for label,p,w,size,tint in [
            ('Sky',(-.374,1.359,2.52),48,1.38,(.952,.941,.881)),
            ('Window',(-1.252,-.117,1.689),26,1.03,(1.,.817,.617)),
            ('Fill',(.143,-.973,1.603),19,.71,(.648,.753,1.)),
        ]:
            l=bpy.data.lights.new(name+' | '+label,type='AREA')
            l.energy=w
            l.shape='DISK'
            l.size=size
            l.color=tint
            ob=bpy.data.objects.new(l.name,l)
            rig.objects.link(ob)
            ob.location=V(p)+V((2.44*i,0,0))
            ob.rotation_euler=(V((-.293,.437,.815))-V(p)).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update()
    for ob in rig.objects:
        ob.hide_set(True)
    for group in store:
        for ob,_,kind,_,_ in group:
            if kind==2:
                # The pane stays transparent in renders, hidden in solid mode.
                ob.visible_shadow=False
                ob.hide_set(True)
            elif kind==3:
                # The closed hand assembly remains fully editable. Keep the
                # bare steering controls visible when first opening the file.
                ob.hide_set(True)
    notes=bpy.data.texts.new('Driver compartments')
    notes.write('Every car has two cameras. Driver is the wide driving view. Detail frames the instruments.\n')
    notes.write('To inspect a gloved grip, unhide the objects inside that car’s Gloves collection.\n')
    notes.write('Cabin, Wheel, Glass and Gloves are separate collections.\n')
    notes.write('The glass collection is hidden in solid view to expose the controls.\n')
    notes.write('Each Instruments collection contains a frozen sample of the live telemetry and route.\n')
    notes.write('The instant shown is saved on the collection as sample_kmh, sample_rpm and sample_gear.\n')
    notes.write('Each Officina layer contains the instrument lettering as editable Bézier paths.\n')
    notes.write('The matching plain-text copies in Instruments are hidden for reference.\n')
    notes.write('The sample uses simplified fills. The browser animates each dial and draws the live map.\n')
    notes.write('Run node tools/cockpit-layout.mjs before rebuilding after any instrument layout edits.\n')
    notes.write('Gauges, selector, pedals, paddles, fingers, mirrors, wipers and damage all move in game.\n')
    for src in ('cockpit.py','cockpit-hands.py','cockpit-trim.py','cockpit-lower.py','cockpit-layout.py','cockpit-studio.py'):
        txt=bpy.data.texts.new(src)
        txt.write((ROOT/'art'/src).read_text(encoding='utf-8'))
    for src in ('tools/cockpit-layout.mjs','src/cockpit-dials.js','src/instrument-type.js','temp/cockpit-layout.json'):
        txt=bpy.data.texts.new(Path(src).name)
        txt.write((ROOT/src).read_text(encoding='utf-8'))
