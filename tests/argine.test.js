import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {Vector3,PerspectiveCamera,Frustum,Matrix4} from 'three'
import {Argine,parseArgine} from '../src/argine.js'
import {envelopes} from '../src/argine-sites.js'
import {scatter,STRIDE} from '../src/scatter.js'
import {StoneView} from '../src/stone-view.js'
import {CHUNK,roadPoint,heading,grade,bank} from '../src/route.js'
const file=await readFile(new URL('../public/models/argine.bin',import.meta.url))
const buf=file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength)

test('Woodrush, mica and deadfall include root sockets and bounded vertex data',()=>{
  const beds=parseArgine(buf)
  assert.equal(beds.length,3)
  assert.throws(()=>parseArgine(buf.slice(0,-4)))
  assert.throws(()=>parseArgine(new ArrayBuffer(16)))
  for(const [kind,geo] of beds.entries()){
    const [a,b,c]=envelopes[kind]
    const {position:p,normal:n,uv,info}=geo.attributes
    assert.equal(p.count,uv.count)
    assert(geo.index.count>330&&geo.index.count<=480)
    for(const i of geo.index.array)assert(i<p.count)
    const labels=new Set()
    for(let i=0;i<p.count;i++){
      labels.add(info.getX(i))
      assert(Math.hypot(p.getX(i)/a,p.getY(i)/b,p.getZ(i)/c)<1)
      assert(Math.abs(uv.getY(i))<1&&Math.abs(uv.getX(i))<1)
      assert([p.getX(i),p.getY(i),p.getZ(i)].every(x=>Math.abs(x)<=1))
      assert(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5)
    }
    assert(labels.has(0)&&labels.has(1)&&labels.has(4))
  }
})

test('Nearby beds stay grounded and inside a bounded view selection as the lens turns',()=>{
  const cache=new Map()
  const landscape={get:(_,i)=>{
    if(!cache.has(i))cache.set(i,scatter(i))
    return cache.get(i)
  }}
  const player={value:new Vector3()},view=new StoneView(player)
  const banks=new Argine(parseArgine(buf),{playerPos:player})
  const point=new Vector3(),p=new Vector3(),m=new Matrix4()
  const lens=new PerspectiveCamera(50,1.77,.165,300)
  const frustum=new Frustum()
  let total=0,frames=0,kept=0,peak=0
  for(const start of [0,266,4078,5236,9790,13391,22978]){
    let last=-1000
    cache.clear()
    for(let frame=0;frame<41;frame++){
      const d=start+frame*.44
      const moved=d-last>=5.5
      if(moved)last=d
      const theta=heading(d)+.21*Math.sin(frame*.22)
      roadPoint(d,2.553*Math.sin(frame*.23),0,p)
      player.value.copy(p)
      lens.position.copy(p)
      lens.position.x-=Math.sin(theta)*6
      lens.position.z+=Math.cos(theta)*6
      lens.position.y+=2.517-grade(d)*6
      lens.rotation.set(Math.atan(grade(d))-.151,-theta,.429*bank(d),'YXZ')
      lens.updateMatrixWorld()
      frustum.setFromProjectionMatrix(m.multiplyMatrices(lens.projectionMatrix,lens.matrixWorldInverse))
      if(view.begin(d,lens,false,moved))banks.populate({landscape,density:1,last},view.eye,0,-1,2.7,false,view)
      let count=0
      for(const [id,layer] of banks.layers.entries()){
        assert(layer.count<layer.instanceMatrix.count)
        count+=layer.count*layer.geometry.index.count/3
        const seen=new Set()
        for(let i=0;i<layer.count;i++)seen.add(layer.instanceMatrix.array[i*16+14])
        for(let j=Math.floor(d/CHUNK)-1;j<=Math.floor(d/CHUNK)+1;j++){
          const a=landscape.get('grove',j)
          for(let offset=a.length-STRIDE;offset>=0;offset-=STRIDE){
            if(a[offset+19]<31)break
            if(a[offset+19]!==31+id)continue
            point.fromArray(a,offset+12)
            if(Math.hypot(point.x-p.x,point.z-p.z)>banks.ranges[id]+a[offset+3]*1.3)continue
            if(!frustum.containsPoint(point))continue
            assert(seen.has(point.z))
            kept++
          }
        }
      }
      peak=Math.max(peak,count)
      total+=count
      frames++
    }
  }
  console.log({kept,frames,peak,average:Math.round(total/frames)})
  assert(total/frames<29000&&peak<47000)
  assert(kept>1000)
})
