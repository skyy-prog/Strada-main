// Run with --survey to read the old lake alone before modelling.
// Normal mode checks the actual on-disk Blender export in physical metres.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {roadPoint} from '../src/route.js'

function packet(name,validate=false){
  const packed=readFileSync(new URL('../public/models/'+name+'.bin',import.meta.url))
  const raw=gunzipSync(packed)
  assert.equal(raw.subarray(0,4).toString(),'LAGO')
  let off=4
  const u32=()=>{const v=raw.readUInt32LE(off);off+=4;return v}
  const tiles=u32()
  const parts=[]
  for(let i=0;i<tiles;i++){
    const pole=u32()|0
    const groups=u32()
    let vertices=0
    for(let id=0;id<groups;id++){
      const n=u32(),k=u32()
      const xyz=off,norm=off+n*6,col=norm+n*3,idx=col+n*4
      off=idx+k*2
      vertices+=n
      const vertex=j=>({
        x:raw.readInt16LE(xyz+j*6)/8-2048,
        y:pole-raw.readInt16LE(xyz+j*6+4)/8,
        z:raw.readInt16LE(xyz+j*6+2)/8,
        nx:raw.readInt8(norm+j*3)/127,
        ny:-raw.readInt8(norm+j*3+2)/127,
        nz:raw.readInt8(norm+j*3+1)/127,
        r:raw[col+j*4],g:raw[col+j*4+1],b:raw[col+j*4+2],kind:raw[col+j*4+3]
      })
      const part={pole,id,n,k,vertex,tri:j=>raw.readUInt16LE(idx+j*2)}
      if(validate){
        assert(k>0&&k%3===0&&n>=3)
        assert(n<65536)
      }
      parts.push(part)
    }
    assert(vertices<65536)
  }
  assert.equal(off,raw.length)
  return {packed:packed.length,tiles,parts}
}
const old=packet('lago')
const views=[
  {d:22636,x:136,y:21444,z:82,heading:0},
  {d:23650,x:207,y:22414,z:53,heading:-.24},
  {d:24000,x:124,y:22750,z:42,heading:0}
]
const sun=-.536,el=.062
const sight=(p,v)=>({
  az:Math.atan2(p.x-v.x,p.y-v.y),
  elev:Math.atan2(p.z-v.z,Math.hypot(p.x-v.x,p.y-v.y))
})
const m=Math.round
const coast=new Map(),hulls=[]
for(const part of old.parts){
  const {pole,id,n,vertex}=part
  if(pole<22400)continue
  if(id===0){
    for(let j=0;j<n;j++){
      const {x,y,z}=vertex(j)
      if(y<23400||z<-.12)continue
      coast.set(y,Math.max(x,coast.get(y)??-Infinity))
    }
  }else if(id===2){
    for(let j=0;j<n;j++){
      const {x,y,z}=vertex(j)
      if(x<-1540||y<23660||y>26900||z<9)continue
      if(!hulls.some(h=>Math.hypot(h.x-x,h.y-y)<20))hulls.push({x,y,z})
    }
  }
}
function survey(){
  console.log('West shore and sight lines to the centre of the solar disc')
  for(let y=23700;y<=26700;y+=150){
    const maxX=Math.max(...[...coast.entries()].filter(([t])=>Math.abs(t-y)<92).map(([,x])=>x))
    const rays=views.map(v=>[m(v.x+Math.tan(sun)*(y-v.y)),m(v.z+Math.tan(el)*(y-v.y)/Math.cos(sun))].join('/'))
    console.log(y,'west',m(maxX),'sun x/h',...rays)
  }
  console.log('Existing sailboats (x y)',hulls.map(({x,y})=>m(x)+' '+m(y)).join(', '))
}
if(process.argv.includes('--survey')){
  survey()
  process.exit(0)
}

// The Blender exporter sorts each collection by survey number. All
// submeshes in a packet must fit the game's single Uint16 index array.
const chart=packet('promontorio',true)
const names=[
  'Main shore','Scarp','Shingle','Quay','Stairs','Church','Campanile','Village','Gardens',
  'Fort walls','Keep','Viaduct','Vines','Farms','Cypresses','Pines','Oaks','Woodland',
  'Crest','Islets','Grove','Stacks'
]
assert.equal(chart.tiles,1)
assert(chart.packed<1_000_000)
assert.equal(chart.parts.length,names.length)
const faces=[],points=[],byName=new Map(),edges=new Map()
const fields=new Map()
const key=(x,y)=>(x+100)*1024+y
const cell=x=>Math.floor(x/48)
const turn=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
function indexLand(a,b,c){
  const area=turn(a,b,c)
  assert(area>0,'Reversed or degenerate ground triangle')
  for(const [u,v] of [[a,b],[b,c],[c,a]]){
    const edge=Math.min(u.i,v.i)*65536+Math.max(u.i,v.i)
    const direction=u.i<v.i?1:-1
    if(!edges.has(edge))edges.set(edge,{uses:0,direction:0,z:Math.max(u.z,v.z)})
    const q=edges.get(edge)
    q.uses++
    q.direction+=direction
  }
  for(let i=cell(Math.min(a.x,b.x,c.x));i<=cell(Math.max(a.x,b.x,c.x));i++){
    for(let j=cell(Math.min(a.y,b.y,c.y));j<=cell(Math.max(a.y,b.y,c.y));j++){
      const k=key(i,j)
      if(!fields.has(k))fields.set(k,[])
      fields.get(k).push({a,b,c,area})
    }
  }
}
function ground(p){
  let h=-Infinity
  for(const {a,b,c,area} of fields.get(key(cell(p.x),cell(p.y)))??[]){
    const u=turn(b,c,p)/area,v=turn(c,a,p)/area,w=1-u-v
    if(Math.min(u,v,w)>-1e-8)h=Math.max(h,a.z*u+b.z*v+c.z*w)
  }
  return h
}
const minimum=[Infinity,Infinity,Infinity],maximum=[-Infinity,-Infinity,-Infinity]
for(const part of chart.parts){
  const {pole,id,n,k,vertex,tri}=part
  assert.equal(pole,24320)
  const name=names[id]
  const group={points:[],faces:[],name}
  byName.set(name,group)
  const land=name==='Main shore'||name==='Islets'
  for(let j=0;j<n;j++){
    const p=vertex(j)
    const {x,y,z,kind,nx,ny,nz}=p
    for(const [i,t] of [x,y,z].entries()){
      minimum[i]=Math.min(minimum[i],t)
      maximum[i]=Math.max(maximum[i],t)
    }
    assert(x< -230||y>=24150,'End-of-road exclusion')
    assert((kind>=1&&kind<=9)||(kind>=11&&kind<=14))
    assert(Math.abs(Math.hypot(nx,ny,nz)-1)<.008)
    if(kind>10){
      assert(p.g===0||p.g===255)
      assert((p.r-128)%3===0&&Math.abs(p.r-128)<=126&&p.r!==128)
    }
    if(land)assert(kind===9&&nz>=0)
    p.i=points.length;p.used=false;p.id=id
    points.push(p)
    group.points.push(p)
  }
  for(let j=0;j<k;j+=3){
    const a=group.points[tri(j)],b=group.points[tri(j+1)],c=group.points[tri(j+2)]
    assert(a&&b&&c&&a!==b&&b!==c&&c!==a)
    assert(a.kind===b.kind&&b.kind===c.kind,name+' material continuity')
    const ax=b.x-a.x,ay=b.y-a.y,az=b.z-a.z
    const bx=c.x-a.x,by=c.y-a.y,bz=c.z-a.z
    const X=ay*bz-az*by,Y=az*bx-ax*bz,Z=ax*by-ay*bx
    const area=Math.hypot(X,Y,Z)
    assert(area>0,name+' collapsed triangle')
    const face=X*(a.nx+b.nx+c.nx)+Y*(a.ny+b.ny+c.ny)+Z*(a.nz+b.nz+c.nz)
    assert(face>0,name+' mismatched smooth normals')
    if(a.kind>10){
      const pivot=p=>p.y-(p.r-128)/12
      assert.equal(pivot(a),pivot(b))
      assert.equal(pivot(a),pivot(c))
      assert.equal(a.x,b.x)
      assert.equal(a.x,c.x)
    }
    if(land)indexLand(a,b,c)
    a.used=b.used=c.used=true
    const f={a,b,c,name}
    group.faces.push(f)
    faces.push(f)
  }
}
for(const {uses,direction,z} of edges.values()){
  assert(uses===1||uses===2)
  if(uses===2)assert.equal(direction,0)
  else assert(z<=0,'Dry boundary in surveyed coastline')
}
assert(points.every(p=>p.used))
assert(points.length<65536)
assert(faces.length>=45000&&faces.length<=75000)
assert(minimum[0]>=-1386&&minimum[1]>23885&&maximum[0]<=1842&&maximum[1]<26826)
assert(maximum[2]<=530&&maximum[2]>415)
console.log({tiles:chart.tiles,vertices:points.length,triangles:faces.length,bytes:chart.packed,minimum,maximum})

let rooted=0,minDepth=Infinity,maxDepth=-Infinity
for(const p of points){
  if(p.kind<=10||p.g!==0||p.r>=128)continue
  const centre={x:p.x,y:p.y-(p.r-128)/12}
  const depth=ground(centre)-p.z
  minDepth=Math.min(minDepth,depth);maxDepth=Math.max(maxDepth,depth)
  rooted++
}
console.log('Botanical pivots supported by the actual terrain',{rooted,minDepth,maxDepth})
assert(rooted>3500&&minDepth>.34&&maxDepth<5.4)
const square=x=>x*x
const lineDistance2=(a,b)=>{
  const dx=b.x-a.x,dy=b.y-a.y
  const t=Math.max(0,Math.min(1,-(a.x*dx+a.y*dy)/Math.max(1e-22,dx*dx+dy*dy)))
  return square(a.x+dx*t)+square(a.y+dy*t)
}
function triangleDistance2(a,b,c){
  const ab=a.x*b.y-b.x*a.y,bc=b.x*c.y-c.x*b.y,ca=c.x*a.y-a.x*c.y
  if((Math.max(ab,bc,ca)<0)||(Math.min(ab,bc,ca)>0))return 0
  return Math.min(lineDistance2(a,b),lineDistance2(b,c),lineDistance2(c,a))
}
function planClearance(p){
  let distance=Infinity
  for(const {a,b,c} of faces){
    if(Math.max(a.z,b.z,c.z)<=0)continue
    if(p.x+distance<Math.min(a.x,b.x,c.x)||p.x-distance>Math.max(a.x,b.x,c.x)||
       p.y+distance<Math.min(a.y,b.y,c.y)||p.y-distance>Math.max(a.y,b.y,c.y))continue
    distance=Math.min(distance,Math.sqrt(triangleDistance2(
      {x:a.x-p.x,y:a.y-p.y},{x:b.x-p.x,y:b.y-p.y},{x:c.x-p.x,y:c.y-p.y})))
  }
  return distance
}
// Include a one-sample buffer around the interpolated old western bank.
let west=Infinity
for(const p of points){
  if(p.z<=0)continue
  const center=Math.round(p.y/20)*20
  for(let y=center-40;y<=center+40;y+=20)if(coast.has(y))west=Math.min(west,p.x-coast.get(y))
}
const oldIsland=planClearance({x:-721,y:23261})
const boatRoom=Math.min(...hulls.map(planClearance))
console.log('Separation from existing survey (metres)',{west,oldIsland,boatRoom,boats:hulls.length})
assert(west>280&&oldIsland>910&&boatRoom>25&&hulls.length>8)

// Recreate the shader's camera-facing pivot and check line of sight against
// every triangle, including tall trees. This is purely a geometric test.
function cameraAxes(v,az,elevation){
  const c=Math.cos(az),s=Math.sin(az),c0=Math.cos(elevation),s0=Math.sin(elevation)
  return p=>{
    let dx=p.x-v.x,dy=p.y-v.y
    if(p.kind>10){
      const d=(p.r-128)/12
      dy-=d
      const u=d/Math.hypot(dx,dy)
      const x=dx
      dx+=dy*u
      dy-=x*u
    }
    const dz=p.z-v.z
    const along=s*dx+c*dy,right=dx*c-dy*s
    const depth=c0*along+s0*dz
    assert(depth>0)
    return {x:right/depth,y:(dz*c0-s0*along)/depth,depth}
  }
}
function sunClearance(v){
  const projection=cameraAxes(v,sun,el)
  const screen=points.map(projection)
  let distance=Infinity,source=''
  for(const f of faces){
    const a=screen[f.a.i],b=screen[f.b.i],c=screen[f.c.i]
    if(Math.min(a.x,b.x,c.x)>distance||Math.max(a.x,b.x,c.x)<-distance)continue
    const d=Math.sqrt(triangleDistance2(a,b,c))
    if(d<distance){distance=d;source=f.name}
  }
  // The actual solar fringe starts where dot(ray,sun) == .999932.
  const gap=Math.atan(distance)-Math.acos(.999932)
  return {gap,source}
}
function skyline(v,name,landmark){
  const {az,elev}=sight(landmark,v)
  const projected=points.map(cameraAxes(v,az,elev))
  let highest=-Infinity,other=''
  for(const f of faces){
    if(f.name===name)continue
    const a=projected[f.a.i],b=projected[f.b.i],c=projected[f.c.i]
    if(Math.min(a.x,b.x,c.x)>0||Math.max(a.x,b.x,c.x)<0)continue
    for(const [u,w] of [[a,b],[b,c],[c,a]]){
      if(u.x*w.x>0)continue
      const y=u.x===w.x?Math.max(u.y,w.y):u.y+(w.y-u.y)*(-u.x)/(w.x-u.x)
      if(y>highest){highest=y;other=f.name}
    }
  }
  return {gap:-Math.atan(highest),other}
}
const degrees=v=>+(v*180/Math.PI).toFixed(3)
for(const v of views){
  const sunEdge=sunClearance(v)
  const spire=skyline(v,'Campanile',{x:-762.89,y:24520.65,z:152.68})
  const fort=skyline(v,'Keep',{x:-199.1,y:24651.06,z:403.16})
  console.log('Clearance over own coast, degrees',v.d,
    {sun:degrees(sunEdge.gap),spire:degrees(spire.gap),fort:degrees(fort.gap),occluders:[sunEdge.source,spire.other,fort.other]})
  assert(sunEdge.gap>.017&&spire.gap>.005&&fort.gap>.003)
}

// Across both final crossings take a conservative swept angular strip
// inside which the headland must stay below the bottom of the solar disc.
const az0=Math.cos(sun),az1=Math.sin(sun)
const solarCoords=(x,y)=>({u:x*az0-y*az1,v:x*az1+y*az0})
const bounds=points.map(p=>{
  const dy=p.kind>10?(p.r-128)/12:0
  const {u,v}=solarCoords(p.x,p.y-dy)
  return {u,v,z:p.z,r:Math.abs(dy)}
})
const strip=Math.tan(.023)
const discBottom=el-Math.acos(.999932)
let sampleCount=0,leastVertical=Infinity
for(let d=22520;d<=24000;d+=20){
  if(d>=22960&&d<=23152)continue
  const p=roadPoint(d,1.34,2.1)
  const {u,v}=solarCoords(p.x,-p.z)
  let high=-Infinity
  for(const face of faces){
    const a=bounds[face.a.i],b=bounds[face.b.i],c=bounds[face.c.i]
    if(Math.max(a.z,b.z,c.z)<p.y)continue
    const radius=strip*(Math.max(a.v,b.v,c.v)-v)+Math.max(a.r,b.r,c.r)+5
    if(Math.min(a.u,b.u,c.u)>u+radius||Math.max(a.u,b.u,c.u)<u-radius)continue
    high=Math.max(high,(a.z-p.y)/(a.v-v-a.r),(b.z-p.y)/(b.v-v-b.r),(c.z-p.y)/(c.v-v-c.r))
  }
  leastVertical=Math.min(leastVertical,discBottom-Math.atan(high))
  sampleCount++
}
console.log('Conservative sun margin',degrees(leastVertical),'degrees over',sampleCount,'road samples')
assert(leastVertical>.009)

// Confirm that the inlet bridge actually has openings at full depth and
// that both end decks enter solid ground.
const arches=byName.get('Viaduct')
const crossing=s=>({x:-172+398*s,y:24369+234*s-78*Math.sin(Math.PI*s),z:47.7+6.46*s+1.53*Math.sin(Math.PI*s)})
let clearSpans=0
for(let i=0;i<15;i++){
  const s=(i+.5)/15,p=crossing(s)
  if(ground(p)>p.z-11.)continue
  const h=Math.atan2(234-78*Math.PI*Math.cos(Math.PI*s),398)
  const project=q=>({x:(q.x-p.x)*Math.cos(h)+(q.y-p.y)*Math.sin(h),y:q.z-p.z+11.})
  const blocked=arches.faces.some(f=>triangleDistance2(project(f.a),project(f.b),project(f.c))<1e-10)
  assert(!blocked,'Solid masonry across arch '+i)
  clearSpans++
}
console.log('Open viaduct spans',clearSpans)
assert(clearSpans>=9)
for(const s of [0,1]){
  const p=crossing(s)
  assert(ground(p)>p.z-.5,'Unconnected far road')
}

// Connected solids use shared topology, while eaves, masonry trim, windows
// and separate crown shells may have their own vertices. Join touching
// bounding boxes and require a support path down to the lake or soil.
function checkSupport(){
  const link=Int32Array.from(points,p=>p.i)
  function find(i){
    while(link[i]!==i){link[i]=link[link[i]];i=link[i]}
    return i
  }
  function join(a,b){link[find(a)]=find(b)}
  const solid=p=>p.kind<11&&names[p.id]!=='Main shore'&&names[p.id]!=='Islets'
  for(const {a,b,c} of faces){
    if(!solid(a))continue
    join(a.i,b.i)
    join(a.i,c.i)
  }
  const components=new Map()
  for(const p of points){
    if(!solid(p))continue
    const ix=find(p.i)
    if(!components.has(ix))components.set(ix,{ix,part:names[p.id],material:p.kind,supported:false,left:p.x,right:p.x,
      front:p.y,back:p.y,bottom:p.z,top:p.z})
    const r=components.get(ix)
    r.left=Math.min(p.x,r.left);r.right=Math.max(p.x,r.right)
    r.front=Math.min(p.y,r.front);r.back=Math.max(p.y,r.back)
    r.bottom=Math.min(p.z,r.bottom);r.top=Math.max(p.z,r.top)
    if(!r.supported&&(p.z<=0||p.z<ground(p)+.31))r.supported=true
  }
  const items=[...components.values()].sort((a,b)=>a.left-b.left)
  const pad=.88
  for(let i=0;i<items.length;i++){
    const a=items[i]
    for(let j=i+1;j<items.length;j++){
      const b=items[j]
      if(b.left>a.right+pad)break
      if(a.back+pad<b.front||b.back+pad<a.front||a.top+pad<b.bottom||b.top+pad<a.bottom)continue
      join(a.ix,b.ix)
    }
  }
  const linked=new Set(items.filter(r=>r.supported).map(r=>find(r.ix)))
  const unsupported=items.filter(r=>!linked.has(find(r.ix)))
  const count=items.filter(r=>r.supported).length
  console.log('Components checked for support',{solids:items.length,rooted:count,isolated:unsupported.length})
  if(unsupported.length)console.table(unsupported.slice(0,20))
  assert.equal(unsupported.length,0)
  return items.filter(q=>q.part==='Village'&&q.material===2&&q.right-q.left>8&&q.back-q.front>8)
}
const roofs=checkSupport()

// Verify the individual roof ridges still show from both crossings. Casting
// only these survey lines keeps the check independent of pixel resolution.
// Treat transparent grove silhouettes as opaque for a conservative result.
function visibleRoofs(v){
  const pos=points.map(p=>{
    const d=p.kind>10?(p.r-128)/12:0
    const x=p.x-v.x,y=p.y-v.y-d,t=d/Math.hypot(x,y)
    return {x:x+y*t,y:y-x*t,z:p.z-v.z}
  })
  let visible=0
  for(const q of roofs){
    const y=(q.back+q.front)*.5-v.y
    const sx=((q.left+q.right)*.5-v.x)/y,sz=(q.top-v.z+.45)/y
    let blocked=false
    for(const f of faces){
      const a=pos[f.a.i],b=pos[f.b.i],c=pos[f.c.i]
      if(Math.min(a.y,b.y,c.y)>=y-.75)continue
      const ax=a.x-a.y*sx,bx=b.x-b.y*sx,cx=c.x-c.y*sx
      if(Math.min(ax,bx,cx)>0||Math.max(ax,bx,cx)<0)continue
      const az=a.z-a.y*sz,bz=b.z-b.y*sz,cz=c.z-c.y*sz
      if(Math.min(az,bz,cz)>0||Math.max(az,bz,cz)<0)continue
      const A=bx*cz-cx*bz,B=cx*az-ax*cz,C=ax*bz-bx*az
      if(Math.min(A,B,C)<0&&Math.max(A,B,C)>0)continue
      if((a.y*A+b.y*B+c.y*C)/(A+B+C)<y-.75){blocked=true;break}
    }
    if(!blocked)visible++
  }
  return visible
}
const shown=views.map(visibleRoofs)
console.log('Village rooflines visible from the coast road',{roofs:roofs.length,shown})
assert(roofs.length>=42)
assert(shown.every(n=>n>=.82*roofs.length),'A new obstruction hides too much of San Lupo')

console.log('Promontorio survey passed')
