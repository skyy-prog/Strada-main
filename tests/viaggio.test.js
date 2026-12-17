import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3} from 'three'
import {vehicleData} from '../src/motor.js'
import {fetchFleet,localVehicles} from '../src/fleet.js'
import {contactFrame,DentSolver} from '../src/damage-core.js'

// The decoder reads the real STR1 exports locally. No scene, graphics
// context, browser or server is needed to exercise these contracts.
async function workshop(){
  const original=globalThis.fetch
  globalThis.fetch=async path=>new Response(await readFile(new URL('../public/'+path,import.meta.url)))
  try{return await fetchFleet(vehicleData)}
  finally{globalThis.fetch=original}
}
const models=await workshop(),local=models.slice(3)
const packet=i=>readFile(new URL('../public/models/'+i+'-lite.car',import.meta.url))
const near=(x,y,tol)=>assert.ok(Math.abs(x-y)<tol,x+' differs from '+y)

test('Each Viaggio pack keeps the matching chassis header, unique mesh, name and traffic budget',async()=>{
  assert.equal(local.length,3)
  for(const [id,m] of local.entries()){
    const src=models[id],bytes=await packet(id+3),donor=await packet(id)
    assert.equal(m.variant,id+3)
    assert.equal(m.label,localVehicles[id])
    assert.equal(m.id,id)
    assert.ok(m.lite&&!m.calipers)
    assert.deepEqual(bytes.subarray(0,28),donor.subarray(0,28))
    assert.equal(bytes.subarray(0,4).toString(),'STR1')
    for(const key of ['offset','radius','frontRadius','rear','front','tail'])assert.equal(m[key],src[key])
    for(const key of ['body','wheel'])assert.notDeepEqual(m[key].attributes.position.array,
                                                           src[key].attributes.position.array)
    const triangles=(m.body.index.count+4*m.wheel.index.count)/3
    assert.ok(triangles>9000&&triangles<=16000,m.label+' '+triangles)
    const size=g=>8+g.attributes.position.count*16+g.index.count*4
    assert.equal(bytes.length,28+size(m.body)+size(m.wheel))
  }
})

test('All corners are indexed, finite and oriented consistently after STR1 quantisation',()=>{
  const v=new Vector3(),u=new Vector3(),w=new Vector3(),n=new Vector3(),q=new Vector3()
  for(const car of local)for(const g of [car.body,car.wheel]){
    const {position:p,normal,finish}=g.attributes
    assert.equal(p.count,normal.count)
    assert.equal(p.count,finish.count)
    assert.ok(p.array.every(Number.isFinite))
    const touched=new Set(g.index.array)
    assert.equal(touched.size,p.count)
    assert.ok(g.index.array.every(i=>i<p.count))
    let darkest=255,lightest=0
    for(let i=0;i<p.count;i++){
      near(q.fromBufferAttribute(normal,i).length(),32000/32767,.00005)
      const tag=finish.getX(i),shade=finish.getY(i)
      assert.ok(tag>=0&&tag<19)
      darkest=Math.min(darkest,shade)
      lightest=Math.max(lightest,shade)
    }
    assert.ok(darkest>0&&darkest<200&&lightest>225)
    const idx=g.index.array
    for(let j=0;j<idx.length;j+=3){
      const a=idx[j],b=idx[j+1],c=idx[j+2]
      assert.equal(finish.getX(a),finish.getX(b))
      assert.equal(finish.getX(a),finish.getX(c))
      v.fromBufferAttribute(p,a)
      u.fromBufferAttribute(p,b).sub(v)
      w.fromBufferAttribute(p,c).sub(v)
      const face=u.cross(w)
      assert.ok(face.lengthSq()>0)
      n.fromBufferAttribute(normal,a).add(q.fromBufferAttribute(normal,b)).add(q.fromBufferAttribute(normal,c))
      assert.ok(face.dot(n)>0,car.label+' face '+j/3)
    }
  }
})

test('Body overhangs, roof heights, wheel openings and rolling radii fit the physics envelopes',()=>{
  for(const [i,m] of local.entries()){
    const nose=[2.24,2.305,2.215][i],roof=[1.473,1.647,1.742][i]
    const shoulder=[.994,1.04,.955][i]
    const p=m.body.attributes.position
    m.body.computeBoundingBox()
    const {min,max}=m.body.boundingBox
    near(max.z,m.tail,.016)
    near(-min.z,nose,.016)
    near(max.x,-min.x,.001)
    assert.ok(max.x<shoulder+.14&&min.y>.121&&max.y<1.8)
    let top=0,breadth=0
    for(let k=0;k<p.count;k++){
      const x=Math.abs(p.getX(k)),y=p.getY(k),z=p.getZ(k)
      if(y<.94)breadth=Math.max(breadth,x)
      if(x<.05&&Math.abs(z-.55)<.336)top=Math.max(top,y)
    }
    near(top,roof,.017)
    near(breadth,shoulder,.028)
    const rim=m.wheel.attributes.position
    let r=0,half=0
    for(let j=0;j<rim.count;j++){
      r=Math.max(r,Math.hypot(rim.getY(j),rim.getZ(j)))
      half=Math.max(half,Math.abs(rim.getX(j)))
    }
    near(r,m.radius,.000085)
    assert.ok(m.offset+half<shoulder)
    for(const [z,r] of [[m.rear,m.radius],[m.front,m.frontRadius]]){
      let arch=Infinity
      for(let j=0;j<p.count;j++){
        if(Math.abs(p.getX(j))<m.offset+half-.009)continue
        arch=Math.min(arch,Math.hypot(p.getY(j)-r,p.getZ(j)-z))
      }
      assert.ok(arch>r+.026&&arch<r+.147,m.label+' arch radius '+arch)
      let floor=Infinity
      for(let j=0;j<rim.count;j++)floor=Math.min(floor,r+rim.getY(j)*r/m.radius)
      near(floor,0,.000085)
    }
  }
})

test('Headlamps, running lamps, brakes, reversing lamps and plate anchors occupy the right ends',()=>{
  for(const m of local){
    const {position:p,finish:f}=m.body.attributes
    const lights=[new Set(),new Set()]
    for(let i=0;i<p.count;i++){
      const tag=f.getX(i),x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      if(tag===12){
        assert.ok(y<.58&&z>1.8&&Math.abs(x)<.31)
        lights[Number(x>0)].add('plate')
      }
      if(tag===8||tag===9)assert.ok(z>1.6)
      if(Math.abs(x)<.31)continue
      const side=lights[Number(x>0)]
      if(tag===10)side.add(z<-.7?'headlamp':'reverse')
      if(tag===8)side.add('brake')
      if(tag===9)side.add('tail')
    }
    for(const side of lights)assert.deepEqual(side,new Set(['plate','headlamp','reverse','brake','tail']))
  }
})

test('Front and rear registration glyphs face their respective observers',()=>{
  // The number has the same reading order on opposite ends of the vehicle.
  // Compare the normalized outlines both ways, allowing different welds
  // and a slight difference in stroke weight between the two plate sizes.
  function strokes(model,side){
    const {position:p,finish:f}=model.body.attributes
    let a=Infinity,b=-Infinity,z=Infinity
    for(let i=0;i<p.count;i++){
      if(f.getX(i)!==11||side*p.getZ(i)<1.9||Math.abs(p.getX(i))>.27)continue
      a=Math.min(a,p.getY(i))
      b=Math.max(b,p.getY(i))
      z=Math.min(z,side*p.getZ(i))
    }
    const width=side<0?.392:.524
    const letters=[]
    for(let i=0;i<p.count;i++){
      if(f.getX(i)!==3||p.getY(i)<a||p.getY(i)>b||Math.abs(p.getX(i))>width*.404)continue
      if(Math.abs(side*p.getZ(i)-z-.003)>.0001)continue
      letters.push([side*p.getX(i)/width,(p.getY(i)-a)/(b-a)])
    }
    assert.ok(letters.length>38)
    return letters
  }
  for(const m of local){
    const front=strokes(m,-1),back=strokes(m,1)
    for(const [a,b] of [[front,back],[back,front]]){
      for(const [x,y] of a){
        assert.ok(b.some(([u,v])=>Math.abs(x-u)<.005&&Math.abs(y-v)<.016),
                  m.label+' registration stroke mismatch at '+[x,y])
      }
    }
  }
})

test('Independent frontal and rear impacts deform each new shell without changing pooled geometry',()=>{
  for(const model of local){
    const {position,normal,finish}=model.body.attributes
    const pristine=position.array.slice()
    const source={rest:position.array,normal:normal.array,ids:finish.array,
      idx:model.body.index.array,scale:32767,front:model.front,rear:model.rear}
    for(const sign of [-1,1]){
      const solver=new DentSolver(source)
      assert.equal(typeof solver.fit,'function')
      const frame=contactFrame({point:[-.18,.58,sign*2.18],normal:[0,0,sign],
        speed:-sign*24,deltaV:19,traffic:true})
      assert.equal(solver.strike(frame),true)
      let peak=0
      for(let j=2;j<pristine.length;j+=3){
        if(pristine[j]*sign<0)assert.equal(solver.position[j],pristine[j])
        peak=Math.max(peak,sign*(pristine[j]-solver.position[j]))
      }
      assert.ok(peak>.15&&peak<.58)
      assert.ok(solver.position.every(Number.isFinite))
      assert.ok(solver.crease.every(Number.isFinite))
      assert.notDeepEqual(solver.normal,normal.array)
      assert.deepEqual(position.array,pristine)
    }
  }
})
