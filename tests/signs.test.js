import test from 'node:test'
import assert from 'node:assert/strict'
import {kits} from '../src/sign-kits.js'
import {roadSigns,signAt,signPocket,mountingHeight} from '../src/sign-sites.js'
import {roadPoint,STAGE,heading,curve,tunnels,ranges,RAIL,sections,finishName} from '../src/route.js'
import {erect,finishKit} from '../src/placards.js'
import {atlasSize,faces,tunnelCell,shortRun} from '../src/sign-layout.js'
import {signage} from '../src/signage.js'
import {markers} from '../src/alpine.js'
import {Batch} from '../src/road.js'

test('One warning per tunnel and a named direction board precede every destination',()=>{
  assert.equal(new Set(roadSigns.map(s=>s.d)).size,roadSigns.length)
  assert(roadSigns.length>400)
  const boards=kind=>roadSigns.filter(o=>o.boards[0].kind===kind)
  assert.equal(boards('direction').length,6)
  assert.equal(boards('tunnel').length,tunnels.length)
  for(const [i,s] of boards('direction').entries()){
    const lead=(i+1)*STAGE-s.d
    assert(lead>42&&lead<473)
    assert.equal(s.boards[0].cell,i+9)
    assert.equal(faces[i+9].label,(sections[i+1]?.name??finishName).toUpperCase())
  }
  for(const [i,s] of boards('tunnel').entries()){
    const lead=tunnels[i][0]-s.d
    assert(lead>=68&&lead<216)
    assert.equal(s.boards[1].cell,tunnelCell(i))
    assert.equal(faces[s.boards[1].cell].label,(tunnels[i][1]-tunnels[i][0])+' m')
  }
  for(const s of roadSigns){
    assert.equal(signAt(s.d),s)
    assert.equal(s.d%2,0)
    assert(!ranges(s.d,tunnels))
    assert(Number.isFinite(mountingHeight(s,0)))
    assert(signPocket(s.d,s.x,.1,.1)>0)
    assert.equal(signPocket(s.d,100,.1,.1),0)
    if(s.boards[0].kind==='chevron'){
      assert.equal(s.boards[0].cell,s.side<0?1:0)
      assert.equal(s.boards[0].mirror,s.side===1)
      if(s.d>56)assert(s.side*curve(s.d+3)<0)
    }
    for(const b of s.boards){
      assert(b.h-kits[b.kind].h/2>1)
      assert.equal(faces[b.cell].kind,b.kind)
      if(b.kind==='warning'&&b.cell!==3)assert.equal(b.mirror,curve(s.d+54)<0)
      else if(b.kind!=='chevron')assert.equal(!!b.mirror,false)
    }
    if(s.boards.length===2){
      const [a,b]=s.boards
      assert(a.h-b.h>(kits[a.kind].h+kits[b.kind].h)*.5)
    }
  }
  assert.equal(faces[signAt(12).boards[1].cell].label,'3 km')
  assert.equal(faces[shortRun].label,'300 m')
})
test('Folded high-detail signs have forward foil, safe atlas margins and the same face at distance',()=>{
  for(const s of roadSigns){
    const p=roadPoint(s.d,s.x),eye=roadPoint(s.d-30,1.48)
    const vx=eye.x-p.x,vz=eye.z-p.z
    assert((vz*Math.cos(s.yaw)-vx*Math.sin(s.yaw))/Math.hypot(vx,vz)>.78)
    const sign=new Batch()
    erect(sign,s)
    const {index,far,tone,normal,uv}=finishKit(sign)
    assert(far>0&&far<index.length)
    for(let i=far;i<index.length;i++)assert(tone[index[i]*3+2]!==0)
    const a=heading(s.d)
    let cursor=0
    for(const board of s.boards){
      const {x,y,width,height,pad}=faces[board.cell]
      const kit=kits[board.kind],end=cursor+kit.far
      let front=0
      for(;cursor<end;cursor++){
        const i=index[cursor],j=3*i,k=tone[j+2]
        assert(k===0||k===3)
        const dir=k===0?1:-1
        assert(Math.abs(normal[j]+dir*Math.sin(s.yaw))<1e-6)
        assert(Math.abs(normal[j+2]-dir*Math.cos(s.yaw))<1e-6)
        if(k!==0)continue
        front++
        const dx=sign.pos[j]-p.x,dz=sign.pos[j+2]-p.z
        assert(Math.abs(dx*Math.sin(s.yaw)-dz*Math.cos(s.yaw))<.003)
        assert(Math.abs(s.x+dx*Math.cos(a)+dz*Math.sin(a))>RAIL-.22)
        const u=(uv[i*2]*atlasSize-x-pad)/(width-2*pad)
        const v=((1-uv[i*2+1])*atlasSize-y-pad)/(height-2*pad)
        assert(u>=0&&u<=1&&v>=0&&v<=1)
        assert(Math.abs(u-.5-(board.mirror?-1:1)*tone[j]/kit.w)<1e-5)
        assert(Math.abs(v-.5+tone[j+1]/kit.h)<1e-5)
      }
      assert(front>=3)
    }
    assert(cursor<far)
  }
})

test('Rear clamps stay within each plate silhouette on a 30 degree approach',()=>{
  for(const kind of new Set(faces.map(face=>face.kind))){
    const {v,w,h}=kits[kind]
    let fittings=0
    for(let i=0;i<v.length;i+=4){
      const z=v[i+2]/10000
      if(z<=.022)continue
      const x=Math.abs(v[i]/10000)+z*Math.tan(Math.PI/6),y=v[i+1]/10000
      const gap=kind==='warning'?Math.min(y+h/2,h/2-y-Math.sqrt(3)*x):
        kind==='speed'?w/2-Math.hypot(x,y):Math.min(w/2-x,h/2-Math.abs(y))
      assert(gap>.02,kind)
      fittings++
    }
    assert(fittings>0)
  }
})

test('The alpine pole on the inside of a switchback leaves the warning visible',()=>{
  const d=17314
  const b=new Batch()
  markers(b,d)
  assert(b.pos.length>0)
  const p=roadPoint(d),a=heading(d)
  for(let i=0;i<b.pos.length;i+=3){
    const x=(b.pos[i]-p.x)*Math.cos(a)+(b.pos[i+2]-p.z)*Math.sin(a)
    assert(x<0)
  }
})

test('The single sign atlas has isolated gutters and outlines for every character',()=>{
  const cells=Array.from(new Set(faces))
  for(const [i,a] of cells.entries()){
    assert(a.pad>=10&&a.x>=0&&a.y>=0&&a.x+a.width<=atlasSize&&a.y+a.height<=atlasSize)
    for(const b of cells.slice(0,i)){
      assert(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y)
    }
  }
  const oldDoc=globalThis.document,oldPath=globalThis.Path2D
  let glyphs=0
  const c={fill(path){if(path)glyphs++}}
  for(const method of ['beginPath','moveTo','lineTo','arc','arcTo','bezierCurveTo','closePath',
    'roundRect','fillRect','translate','scale','save','restore','stroke'])c[method]=()=>{}
  try{
    globalThis.document={createElement:()=>({getContext:()=>c})}
    globalThis.Path2D=class{constructor(path){assert.match(path,/^M/)}}
    const atlas=signage()
    assert.equal(atlas.image.width,atlasSize)
    assert.equal(atlas.image.height,atlasSize)
    assert(glyphs>100)
    atlas.dispose()
  }finally{
    if(oldDoc===undefined)delete globalThis.document
    else globalThis.document=oldDoc
    if(oldPath===undefined)delete globalThis.Path2D
    else globalThis.Path2D=oldPath
  }
})
