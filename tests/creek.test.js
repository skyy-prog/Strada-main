import test from 'node:test'
import assert from 'node:assert/strict'
import {Batch} from '../src/road.js'
import {creekMesh,streamStone,joinCreek} from '../src/creek.js'
import {CHUNK,creeks,creekHead,roadPoint} from '../src/route.js'

test('Both streams carry water downhill from the surveyed mountain pools',()=>{
  let stones=0
  for(const [a,b] of creeks){
    assert(creekHead(b)>creekHead(a)+8)
    for(let d=a;d<b;d+=2){
      const rock=streamStone(Math.floor(d*.5))
      assert.deepEqual(rock,streamStone(Math.floor(d*.5)))
      assert(rock.d>=d&&rock.d<d+2)
      assert([9,10].includes(rock.j))
      assert(rock.l>5.64&&rock.r<=1)
      assert(creekHead(rock.d+1.5)>creekHead(rock.d-1.5)-.003)
      stones++
    }
  }
  assert(stones>600)
})
test('Adjoining stream meshes share their entire edge, normal and current field',()=>{
  const keys=['position','normal','uv','tone']
  let seams=0,count=0,rough=0,smooth=0,deflected=0
  for(let start=3600;start<5360;start+=CHUNK){
    const data=new Batch()
    creekMesh(data,start,start+CHUNK)
    if(!data.pos.length)continue
    const p=joinCreek(data.packet(),start,start+CHUNK)
    const next=new Batch()
    creekMesh(next,start+CHUNK,start+2*CHUNK)
    if(next.pos.length&&p.uv.at(-1)===start+CHUNK&&next.uv[1]===p.uv.at(-1)){
      const q=joinCreek(next.packet(),start+CHUNK,start+2*CHUNK)
      const row=p.uv.filter((x,i)=>i%2===1&&x===start+CHUNK).length
      assert(row>=17)
      for(const key of keys){
        const step=row*(key==='uv'?2:3)
        assert.deepEqual(p[key].slice(-step),q[key].slice(0,step),key+' at '+(start+CHUNK))
      }
      seams++
    }
    for(let i=0;i<p.position.length;i+=3){
      const d=p.uv[i*2/3+1],l=p.uv[i*2/3]
      const {x,z}=roadPoint(d,l)
      const [r,t,f]=p.tone.subarray(i,i+3)
      assert(Math.abs(p.position[i]-x)<.001&&Math.abs(p.position[i+2]-z)<.001)
      assert(p.normal[i+1]>0)
      assert(r>=0&&r<=1&&Math.abs(t)<=1&&f>=0&&f<=1)
      if(r>.65)rough++
      if(r<.1)smooth++
      if(Math.abs(t)>.2)deflected++
      count++
    }
  }
  assert(seams>=14&&count>44000)
  assert(rough>800&&smooth>19000&&deflected>400)
})
