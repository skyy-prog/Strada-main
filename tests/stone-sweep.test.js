import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Frustum,Matrix4,MeshBasicMaterial,PerspectiveCamera,Vector3} from 'three'
import {stoneBounds,stoneSupport,StoneView} from '../src/stone-view.js'
import {Falesia,parseFalesia} from '../src/falesia.js'
import {Pietra,parsePietra} from '../src/pietra.js'
import {Argine,parseArgine} from '../src/argine.js'
import {roadPoint,heading,random,smooth} from '../src/route.js'

function load(name,parse){
  const buf=readFileSync(new URL('../public/models/'+name+'.bin',import.meta.url))
  return parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength))
}
const rocks=load('falesia',parseFalesia),plants=load('argine',parseArgine),beds=load('pietra',parsePietra)
const all=[...rocks,...plants,...beds]
const {sin,cos,abs,min,max}=Math

test('Projected support contains every exported vertex, eroded endpoint and shoot',()=>{
  const rng=random(0x61d2)
  for(const geo of all){
    const hull=stoneBounds(geo)
    const {position:p,erosion:e,info}=geo.attributes
    for(let n=0;n<26;n++){
      const a=6*rng()-3,b=5*rng()-2.5,c=4*rng()-2
      const limit=stoneSupport(hull.extent,a,b,c)
      let exact=0
      for(let j=0;j<p.count;j++){
        const d=a*p.getX(j)+b*p.getY(j)+c*p.getZ(j)
        exact=max(exact,d)
        if(e)exact=max(exact,d+a*e.getX(j)+b*e.getY(j)+c*e.getZ(j))
        if(plants.includes(geo))assert(abs(info.getW(j))<=1)
      }
      assert(limit>=exact-1e-10)
    }
  }
})

// Independently project all vertices onto each camera plane. Bound every
// possible socket height, gust and erosion endpoint, including points
// outside the frame whose connecting triangle can cross the viewport.
function whollyOutside(planes,player,q){
  const {m,kind,geo,reach}=q
  const {position:p,erosion:e,info}=geo.attributes
  const range=Math.hypot(m[12]-player.x,m[14]-player.z)
  const open=kind==='crag'?1:1-smooth(reach*(kind==='bank'?.704:.644),reach,range)
  for(const plane of planes){
    const a=plane.normal.x,b=plane.normal.y,c=plane.normal.z
    const origin=a*m[12]+b*m[13]+c*m[14]+plane.constant
    if(origin>=0)continue
    const u=a*m[0]+b*m[1]+c*m[2],v=a*m[4]+b*m[5]+c*m[6],w=a*m[8]+b*m[9]+c*m[10]
    const height=Math.hypot(m[4],m[5],m[6])
    let outside=true
    for(let j=0;j<p.count;j++){
      let side=u*p.getX(j)+v*p.getY(j)+w*p.getZ(j)
      if(e)side+=max(0,u*e.getX(j)+v*e.getY(j)+w*e.getZ(j))
      if(kind==='bank'){
        side+=.23*.87*abs(b)
        if(info.getX(j)<.5||info.getX(j)>3.5){
          const h=info.getW(j)
          side+=(.0123*1.5+.0041)*abs(a+.51*c)*h*h+.062*h*(height*b-v)
        }
      }
      if(origin+open*side>=0){outside=false;break}
    }
    if(outside)return true
  }
  return false
}

test('Cached selection survives close sweeps, slides, lens changes and temporal jitter',()=>{
  const rng=random(0x76ad)
  const station=23022,origin=roadPoint(station)
  const player={value:new Vector3()},view=new StoneView(player)
  const lens=new PerspectiveCamera(55,1.77,.077,6600),clip=new Frustum(),matrix=new Matrix4()
  const records=[]
  for(const geo of all){
    const kind=plants.includes(geo)?'bank':rocks.includes(geo)?'crag':'bed'
    for(let n=0;n<7;n++){
      const a=n*2.399+.35*rng(),size=kind==='crag'?2.8:.94
      const reach=kind==='bank'?29.2:kind==='crag'?21.1:15.2
      const radius=n%3===0?reach+2*rng()-1:n%3===1?2+1.9*rng():8+6*rng()
      const m=new Matrix4().makeRotationY(a*1.87)
      m.multiply(new Matrix4().makeRotationX(rng()*1.34-.72))
      m.scale(new Vector3((n%2?1:-1)*size,size*(.4+rng()),size*(.6+rng())))
      m.setPosition(origin.x+radius*sin(a),origin.y+(rng()-.3)*2.1,origin.z+radius*cos(a))
      records.push({geo,m:new Float32Array(m.elements),kind,reach,hull:stoneBounds(geo)})
    }
  }
  let reused=0,omitted=0,accepted=0
  for(let i=0;i<94;i++){
    const d=station+.104*i,angle=heading(d)+.007*i+(i>=28?.81:0)+(i>=64?2.16:0)
    roadPoint(d,(i===39?2.9:.27)*sin(.17*i),0,player.value)
    const pull=i>=46?6.18:.21
    lens.position.copy(player.value).add(new Vector3(-sin(angle)*pull,pull*.27+.893,cos(angle)*pull))
    lens.rotation.set(-.128*sin(.12*i),-angle,.037*cos(.3*i),'YXZ')
    lens.aspect=i<27?16/9:i<58?.63:2.17
    lens.fov=i<32?38:i<47?72:52
    lens.updateProjectionMatrix()
    lens.updateMatrixWorld()
    if(view.begin(d,lens,false,i===0)){
      for(const q of records){
        const {m,kind,reach}=q
        q.draw=Math.hypot(m[12]-view.eye.x,m[14]-view.eye.z)<=reach+view.pad&&
          view.visible(m,0,q.hull,kind==='crag'?0:reach,kind==='bank')
      }
    }else reused++
    lens.projectionMatrix.elements[8]+=(i%2?.87:-.87)/580
    lens.projectionMatrix.elements[9]+=(i%3?.87:-.87)/355
    clip.setFromProjectionMatrix(matrix.multiplyMatrices(lens.projectionMatrix,lens.matrixWorldInverse))
    for(const q of records){
      if(q.draw){accepted++;continue}
      const {m,reach}=q
      if(Math.hypot(m[12]-player.value.x,m[14]-player.value.z)>reach)continue
      assert(whollyOutside(clip.planes,player.value,q),'visible '+q.kind+' at frame '+i)
      omitted++
    }
  }
  assert(reused>=12&&omitted>2000&&accepted>650)
})

test('Unchanged rows reuse both GPU streams and every coarse replacement bit matches the shared depth pass',()=>{
  const material=new MeshBasicMaterial()
  const walls=new Falesia(rocks,material,material)
  const banks=new Argine(plants,{}),patches=new Pietra(beds,material)
  const sets=Array.from({length:11},()=>({count:6,
    instanceMatrix:{array:new Float32Array(16*6)},instanceColor:{array:new Float32Array(3*6)}}))
  const ground=new Float32Array(7*6*20),empty=new Float32Array()
  const landscape={get:(_,i)=>i===0?ground:empty}
  const engine={sets,density:1,last:0,landscape}
  const eye=roadPoint(0),mat=new Matrix4()
  for(let i=0;i<6;i++){
    mat.makeScale(.72,1.12,.8).setPosition(roadPoint(5+i,(i-2.5)*2))
    for(let id=5;id<=10;id++){
      mat.toArray(sets[id].instanceMatrix.array,i*16)
      sets[id].instanceColor.array[3*i]=i+1
    }
    for(let id=27;id<=33;id++){
      const j=((id-27)*6+i)*20
      mat.toArray(ground,j)
      ground[j+19]=id
      ground[j+16]=i+1
    }
  }
  let mode=0
  const cut={changed:true,pad:1,visible:(m,i)=>mode===0||
    (mode===1?m[i+12]>eye.x:mode===2?m[i+12]<eye.x:
      mode===4?m!==sets[7].instanceMatrix.array||i!==32:true)}
  const layers=[...walls.layers,...banks.layers,...patches.layers]
  function populate(){
    for(const group of [walls,banks,patches])group.populate(engine,eye,0,-1,1.8,false,cut)
    for(let i=0;i<6;i++){
      const mesh=walls.layers[i],depth=walls.occluders[i]
      assert.equal(mesh.count,depth.count)
      assert.equal(mesh.instanceMatrix,depth.instanceMatrix)
      assert.equal(mesh.instanceColor,depth.instanceColor)
      let count=0
      for(let j=0;j<6;j++){
        const m=sets[i+5].instanceMatrix.array
        const selected=cut.visible(m,j*16)
        assert.equal(m[j*16+7],Number(selected))
        if(selected){
          assert.equal(m[j*16+12],mesh.instanceMatrix.array[count*16+12])
          count++
        }
      }
      assert.equal(count,mesh.count)
    }
  }
  populate()
  assert.equal(walls.dirtyMask,63)
  const versions=layers.map(m=>m.instanceMatrix.version)
  cut.changed=false
  populate()
  assert.equal(walls.dirtyMask,0)
  assert.deepEqual(layers.map(m=>m.instanceMatrix.version),versions)
  for(mode=1;mode<=3;mode++){
    populate()
    assert.equal(walls.dirtyMask,63)
    const count=mode===3?6:3
    for(const m of layers){
      assert.equal(m.count,count)
      for(let i=0;i<count;i++)assert.equal(m.instanceColor.array[i*3],i+(mode===1?4:1))
    }
  }
  const last=walls.layers.map(m=>m.instanceMatrix.version)
  populate()
  assert.equal(walls.dirtyMask,4)
  assert.deepEqual(walls.layers.map(m=>m.instanceMatrix.version),last.map((n,i)=>n+Number(i===2)))
})


test('The candidate halo stays complete through a chunk crossing and quality change',()=>{
  const layer=new Argine(plants,{}),eye=new Vector3()
  const chunks=new Map()
  for(let i=-1;i<4;i++){
    const data=new Float32Array(20*40)
    for(let j=0;j<40;j++){
      const mark=i*80+2*j
      new Matrix4().makeTranslation(3,0,-mark).toArray(data,20*j)
      data[20*j+19]=31
    }
    chunks.set(i,data)
  }
  const nature={last:-1000,density:.68,landscape:{get:(_,i)=>chunks.get(i)}}
  const cut={pad:1,visible:()=>true}
  for(let k=0;k<88;k++){
    const d=63+k*1.14
    cut.changed=d-nature.last>5.5||k===9
    if(cut.changed)nature.last=d
    if(k===9)nature.density=1.38
    eye.set(0,0,-d)
    layer.populate(nature,eye,0,-1,1.8,false,cut)
    const target=layer.layers[0]
    let cursor=0
    for(let p=-80;p<320;p+=2){
      if(Math.hypot(3,p-d)>23.84*nature.density+cut.pad)continue
      assert.equal(target.instanceMatrix.array[cursor*16+14],-p)
      cursor++
    }
    assert.equal(target.count,cursor)
  }
})
