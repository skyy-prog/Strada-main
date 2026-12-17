import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {gatherPrograms,warmDevice,loaderProgress} from '../src/warmup.js'
import {readSurface} from '../src/sonic-state.js'

test('Offline decoding hands the loading bar to the engine without moving backwards',()=>{
  const values=[],label={}
  const root={style:{setProperty:(name,value)=>{assert.equal(name,'--loaded');values.push(+value)}}}
  const progress=loaderProgress(root,label,true)
  for(const n of [0,.054,.03,.55,.49,.82,.97,1,1.08])progress(n,n<.95?'Loading':'Ready')
  assert.equal(values[0],.21)
  assert.equal(values.at(-1),1)
  assert.equal(label.textContent,'Ready')
  assert.deepEqual(values,[...values].sort((a,b)=>a-b))
  const web=loaderProgress(root,label,false)
  web(0,'Opening the route')
  assert.equal(values.at(-1),.03)
})
test('Program warmup visits each material and instance variant once and restores the active target',async()=>{
  const geo=new T.BoxGeometry()
  const make=()=>new T.Mesh(geo,new T.ShaderMaterial())
  const scene=new T.Scene(),sky=make()
  const one=make(),two=make(),group=new T.Group()
  two.material=one.material
  const tree=new T.InstancedMesh(geo,two.material,1)
  tree.setColorAt(0,new T.Color())
  group.add(one,two,tree)
  scene.add(sky,group)
  const programs=gatherPrograms([group,sky,one,two,tree])
  assert.equal(programs.length,3)
  assert(programs.some(x=>x.isInstancedMesh))
  assert.equal(one.parent,group)
  assert.deepEqual(group.children,[one,two,tree])
  const calls=[],start=new T.WebGLRenderTarget(1,1),introspected=new Set()
  let active=start,loaded=0
  const r={
    properties:{get:mat=>({currentProgram:{getUniforms:()=>introspected.add(mat),getAttributes:()=>{}}})},
    getRenderTarget:()=>active,setRenderTarget:t=>{active=t},getContext:()=>({isContextLost:()=>false}),
    initTexture:t=>{assert(t.isTexture);loaded++},
    async compileAsync(g,cam,world){
      assert.equal(scene,world)
      assert(cam.isPerspectiveCamera)
      assert(g.children.length<=5)
      const now=active
      g.traverse(o=>{if(o.isMesh)calls.push([o.material,now])})
      await Promise.resolve()
      assert.equal(active,start)
    }
  }
  const mainTarget=new T.WebGLRenderTarget(1,1),tex=new T.Texture({width:1,height:1})
  const game={r,scene,camera:new T.PerspectiveCamera(),sky,stage:group,nature:{root:tree,sets:[,,,,,tree],depth:new T.ShaderMaterial()},
    car:make(),reflector:make(),basin:{root:make()},optics:{passes:Array.from({length:5},make)},shadowDepth:new T.MeshDepthMaterial(),mainTarget,
    u:{atlas:{value:tex},other:{value:tex},target:{value:mainTarget.texture}},preloadMaps:['atlas','other','target']}
  const hidden=make()
  hidden.visible=false
  scene.add(hidden)
  const fx={root:new T.Group(),wear:tex,heat:new T.Vector4()}
  const particle=make()
  fx.root.add(particle)
  fx.root.visible=false
  game.crashes=fx
  const firstMaterial=game.car.material
  game.car.shell=game.car
  game.reflector.shell=game.reflector
  game.reflector.material.defines={LITE:1}
  const progress=[]
  await warmDevice(game,n=>progress.push(n))
  assert.equal(loaded,1)
  assert.deepEqual(progress,[...progress].sort((a,b)=>a-b))
  assert.equal(progress.at(-1),1)
  assert(introspected.has(hidden.material))
  assert(introspected.has(particle.material))
  assert.equal(game.impactPrograms.length,2)
  for(const o of game.impactPrograms){
    assert(introspected.has(o.material))
    assert(!o.visible)
    assert.match(o.material.fragmentShader,/brokenPane/)
  }
  assert.equal(game.impactPrograms[1].material.defines.LITE,1)
  assert.equal(game.car.material,firstMaterial)
  assert(calls.some(([mat])=>mat===game.nature.depth))
  assert(calls.some(([mat])=>mat===game.shadowDepth))
  for(const [mat,to] of calls)assert.equal(to,mat===game.optics.passes[3].material?null:mainTarget)
  assert.equal(active,start)
  assert.equal(tree.material,one.material)
})
test('Road contact table samples the packed fields continuously without a graphics context',async()=>{
  const was=globalThis.fetch
  const maps={weather:{value:{}},fields:{value:{}}}
  const data=await readFile(new URL('../public/models/contact.bin',import.meta.url))
  assert.equal(data.length,49152)
  try{
    globalThis.fetch=async p=>{assert.equal(p,'./models/contact.bin');return new Response(data)}
    const sample=await readSurface(maps)
    assert.equal(typeof sample,'function')
    let high=0,low=1,saturated=0,dry=0,total=0
    for(const l of [-2.61,-1.89,1.91,2.52])for(let i=-500;i<12000;i+=2){
      const d=i*.5
      const x=sample(l,d)
      high=Math.max(x,high);low=Math.min(x,low)
      assert(Math.abs(sample(l,d+.000001)-x)<.00025)
      if(x>.8)saturated++
      if(x<.05)dry++
      total++
    }
    assert(high>.99&&low<.01&&saturated>.015*total&&dry>.09*total)
    globalThis.fetch=async()=>new Response(new Uint8Array(31))
    assert.equal(await readSurface(maps),null)
    assert.equal(await readSurface(null),null)
  }finally{globalThis.fetch=was}
})

test('Parallel linking overlaps two small batches but serialises alternate layouts of the same shader',async()=>{
  const geometry=new T.BoxGeometry()
  const make=()=>new T.Mesh(geometry,new T.ShaderMaterial())
  const scene=new T.Scene(),sky=make()
  const car=make(),other=make()
  scene.add(car,other,sky)
  for(let i=0;i<5;i++)scene.add(make())
  const tree=new T.InstancedMesh(geometry,car.material,1)
  tree.setColorAt(0,new T.Color())
  scene.add(tree)
  for(let i=0;i<12;i++)scene.add(make())
  const mainTarget=new T.WebGLRenderTarget(1,1)
  const busy=new Set(),pending=new Set()
  let high=0,target=null,layouts=0,submissions=0
  const r={
    extensions:{has:k=>k==='KHR_parallel_shader_compile'},
    getRenderTarget:()=>target,
    setRenderTarget:t=>{target=t},
    properties:{get:mat=>({currentProgram:{getUniforms:()=>{
      assert(pending.has(mat))
      pending.delete(mat)
    },getAttributes:()=>{}}})},
    async compileAsync(group){
      assert(group.children.length<=5)
      const list=group.children.map(x=>x.material)
      for(const m of list){
        assert(!pending.has(m))
        pending.add(m)
        if(m===car.material)layouts++
      }
      submissions++
      busy.add(group)
      high=Math.max(high,busy.size)
      await new Promise(resolve=>setTimeout(resolve,list.includes(car.material)?12:1))
      assert.equal(target,null)
      busy.delete(group)
    }
  }
  const game={r,scene,camera:new T.PerspectiveCamera(),sky,car,reflector:other,nature:{sets:[]},
    basin:{root:make()},optics:{passes:Array.from({length:5},make)},shadowDepth:new T.MeshDepthMaterial(),mainTarget}
  await warmDevice(game)
  assert.equal(high,2)
  assert.equal(layouts,2)
  assert(submissions>=6)
  assert.equal(pending.size,0)

  // A full landscape uses three lanes on larger machines. A late instance
  // variant may be preceded by many independent jobs in another lane.
  const before=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  const cockpit=make()
  game.cockpit={root:cockpit}
  for(let i=0;i<50;i++)scene.add(make())
  try{
    for(const [cores,parallel,lanes] of [[12,true,3],[4,true,2],[16,false,1]]){
      Object.defineProperty(globalThis,'navigator',{value:{hardwareConcurrency:cores},configurable:true})
      r.extensions.has=k=>parallel&&k==='KHR_parallel_shader_compile'
      layouts=high=submissions=0
      await warmDevice(game)
      assert.equal(high,lanes)
      assert.equal(layouts,2)
      assert(submissions>9)
      assert.equal(pending.size,0)
      assert.equal(busy.size,0)
      assert.equal(target,null)
    }
  }finally{
    if(before)Object.defineProperty(globalThis,'navigator',before)
    else delete globalThis.navigator
  }
})
