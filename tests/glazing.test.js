import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {Box3,Matrix4,Ray,Sphere,Vector3 as Point,Vector4} from 'three'
import {cabins} from '../src/glazing.js'
import {Motor,vehicleData} from '../src/motor.js'
import {prepareGlass} from '../src/damage-glass.js'
import {PanelDamage} from '../src/damage.js'
import {unpackCockpits} from '../src/cockpit.js'
import {makeGrip} from '../src/cockpit-hands.js'
import {common} from '../src/light.js'

// Use the actual pane, column and seat dimensions. All the checks are
// metric ray tests. No canvas, renderer or GL device is involved.
const stock=[],prior=globalThis.fetch
try{
  globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
  for(let id=0;id<3;id++)stock.push(await vehicleData(id))
}finally{globalThis.fetch=prior}
const packed=await readFile(new URL('../public/models/cockpit.bin',import.meta.url))
const unpacked=packed[0]===31?gunzipSync(packed):packed
const interiors=unpackCockpits(unpacked.buffer.slice(unpacked.byteOffset,unpacked.byteOffset+unpacked.length))
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`)
const aim=(p,q)=>new Ray(p,q.clone().sub(p).normalize())

function panes(data){
  const {position,normal,finish}=data.body.attributes
  const {label}=prepareGlass({rest:position.array,normal:normal.array,ids:finish.array,
    variant:data.id,scale:32000})
  const index=data.body.index.array,triangles=[]
  for(let i=0;i<index.length;i+=3){
    const j=index[i],tag=label[j]
    if(!tag)continue
    triangles.push([tag,...[j,index[i+1],index[i+2]].map(k=>new Point().fromBufferAttribute(position,k))])
  }
  function entry(eye,target){
    const ray=aim(eye,target),pt=new Point()
    let first=Infinity,window=0,point
    for(const [tag,a,b,c] of triangles){
      if(!ray.intersectTriangle(a,b,c,false,pt))continue
      const t=eye.distanceTo(pt)
      if(t<first){first=t;window=tag;point=pt.clone()}
    }
    assert.ok(point)
    return {window,point,behind:aim(point,target)}
  }
  return {label,entry}
}

// Independent sphere intersection in unit space. Restore the physical
// distance instead of using the shader's quadratic in scaled metres.
function cushion(ray,centre,radius,recline=false){
  const {origin:p,direction:d}=ray.clone()
  if(recline){p.z-=.237*(p.y-.921);d.z-=.237*d.y}
  p.sub(centre).divide(radius)
  d.divide(radius)
  const scale=d.length(),local=new Ray(p,d.normalize())
  const hit=local.intersectSphere(new Sphere(new Point(),1),new Point())
  return hit?hit.distanceTo(p)/scale:Infinity
}

const visor=new Point(-.345,1.105,.18)
const helmet=ray=>cushion(ray,new Point(-.345,1.062,.232),new Point(.113,.136,.139))
const passenger=new Point(.345,1.066,.475)

// Physical offset from the projected steering hoop, in metres. The
// first-person model supplies independent, animated contact points.
function hoop(x,y,id){
  if(id===1){
    const v=y*y/Math.max(x*x+y*y,.0001)
    const h=(y-v*(y<0?.008:.015))*(y<0?1.22963:1.11409)
    return (x**4+h**4)**.25*(1+.082*v*(1-v))-.166
  }
  if(id===2)return Math.hypot(x,y)-.178
  const arc=Math.hypot(x*1.04094,y)-.178
  const flat=-.143-y+.017*Math.min(x*x*68.2,1)**3
  return y>=-.126?arc:Math.max(arc,flat*.87)
}

function headPad(ray,id){
  const {origin:p,direction:d}=ray.clone()
  p.z-=.237*(p.y-.921)
  d.z-=.237*d.y
  const pivot=new Point(.345,1.061,.451)
  const size=new Point(.138,cabins[id].rest,.078)
  const roll=id===2?new Point(.052,.046,.078):new Point(.07,.077,.078)
  const q=new Ray(p.sub(pivot),d).intersectBox(new Box3(size.clone().negate(),size),new Point())
  if(!q)return Infinity
  const core=size.clone().sub(roll)
  pivot.add(q.clamp(core.clone().negate(),core))
  return cushion(ray,pivot,roll,true)
}

for(const data of stock){
  const {id,label:name}=data,trim=cabins[id],{rail,rake}=trim
  const {label,entry}=panes(data)
  const pad=ray=>headPad(ray,id)
  test(name+' admits only bonded windows and follows the measured pane slopes',()=>{
    const {position:p,finish:f}=data.body.attributes
    const worst=[0,0,0,0],count=[0,0,0,0]
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=label[i]-1
      const active=f.getX(i)===1&&y>.73&&z> -1.32&&z<1.69
      if(active!==(k>=0))assert.fail('Incorrect projection mask at '+i)
      if(!active)continue
      const gap=Math.abs(x)+rail[1]*(y-1)-(rail[0]-.102)
      assert.ok(Math.abs(gap)>.01)
      assert.equal(gap>=0,k>=2)
      assert.equal(gap<0&&z>=.3,k===1)
      if(k<2?(Math.abs(x)>.053||y<.81||y>1.17):Math.abs(z)>.415)continue
      const delta=k<2?Math.abs(z)-rake[k]+rake[k+2]*(y-1):Math.abs(x)-rail[0]+rail[1]*(y-1)
      worst[k]=Math.max(worst[k],Math.abs(delta))
      count[k]++
    }
    assert.ok(count.every(n=>n>10))
    assert.ok(worst.every((gap,k)=>gap<(k<2?.026:.041)))
  })
  test(name+' gives the visor and both sides of the headrest real parallax through four separate panes',()=>{
    const front=new Point(0,1.12,-4)
    const driver=entry(front,visor)
    const left=entry(new Point(-3,1.12,.18),visor)
    const right=entry(new Point(3,1.12,.07),passenger)
    const rear=entry(new Point(0,2.067,5.39),passenger)
    const second=entry(front,passenger)
    assert.deepEqual([driver.window,left.window,right.window,rear.window,second.window],[1,3,4,2,1])
    const check=(distance,min,max)=>assert.ok(distance>min&&distance<max,String(distance))
    check(helmet(driver.behind),.475,.711)
    check(helmet(left.behind),.213,.338)
    check(pad(right.behind),.18,.34)
    check(pad(rear.behind),.155,.524)
    check(pad(second.behind),.84,1.107)
    for(const x of [-1.25,1.25]){
      const moved=new Point(x,1.12,-4)
      const shift=entry(moved,visor)
      assert.equal(shift.window,1)
      assert.ok(Math.abs(shift.point.x-driver.point.x)>.113)
      assert.ok(Number.isFinite(helmet(shift.behind)))
      // Keeping the same point on the windscreen now misses the helmet.
      assert.equal(helmet(aim(moved,driver.point)),Infinity)
    }
  })
  test(name+' keeps both gloved hands on the actual cockpit rim through full lock and the sliding transition',()=>{
    const car=new Motor(data,{},common,0),grip=makeGrip()
    const {cabinLeft,cabinRight,cabinReach,cabinMotion}=car.params
    const rim=interiors[id].wheel.attributes.position
    const zAxis=new Point(0,0,1),point=new Point()
    const angle=-interiors[id].phi,reach=cabinReach.value
    near(reach.x,Math.cos(angle));near(reach.y,Math.sin(angle))
    for(let i=-45;i<=45;i++){
      const a=Math.max(-4.43,Math.min(4.43,i*.1))
      car.pose(0,-i*.1/trim.helm[3],0,0,0,0,0)
      grip.pose(id,a)
      near(cabinMotion.value.x,Math.cos(a));near(cabinMotion.value.y,Math.sin(a))
      const shade=grip.uniforms.gripShade.value
      for(let k=0;k<2;k++){
        const side=k===0?-1:1,arm=(k?cabinRight:cabinLeft).value
        const tangent=point.set(0,1,0).applyQuaternion(grip.uniforms.palms.value[k])
        near(arm.z,tangent.x);near(arm.w,tangent.y)
        const local=new Point(arm.x,arm.y,reach.getComponent(k+2)).applyAxisAngle(zAxis,-a)
        near(local.x,shade.getComponent(k*2))
        near(local.y,shade.getComponent(k*2+1))
        near(hoop(local.x,local.y,id),0,.0015)
        // Check the actual grip volume against the independent Blender
        // surface. A zero-depth or detached hand would miss the rim.
        let hits=0,nearest=Infinity
        for(let j=0;j<rim.count;j++){
          point.fromBufferAttribute(rim,j).sub(local)
          const d=point.lengthSq()
          if(d>.011)continue
          nearest=Math.min(nearest,d)
          point.applyAxisAngle(zAxis,a)
          const x=((point.x*arm.w-point.y*arm.z)*side-.008)/.038
          const y=(point.x*arm.z+point.y*arm.w-.009)/.062
          const z=(point.z-.006)/.046
          if(x*x+y*y+z*z<1)hits++
        }
        assert.ok(hits>150&&nearest<.025**2,'Wheel contact at '+a+' hand '+k)
      }
    }
    car.material.dispose()
  })
  test(name+' keeps the column aligned with the first-person model and damage uniforms',()=>{
    const car=new Motor(data,{},common,0)
    const panel=new PanelDamage(car,null,new Vector4())
    const {cabinMotion,cabinColumn}=car.material.uniforms
    const model=interiors[id]
    near(model.x,-.345)
    near(cabinColumn.value.x,model.y)
    near(cabinColumn.value.y,model.z)
    near(cabinColumn.value.z,Math.tan(-model.phi))
    assert.equal(panel.material.uniforms.cabinMotion,cabinMotion)
    assert.ok(panel.material.fragmentShader.includes('cabinView('))
    assert.ok(panel.material.fragmentShader.includes('brokenPane(gl_FragColor.rgb)'))
    // A pitched car on a bend must present the same view to a camera
    // fixed relative to its shell, including late in the 24 km course.
    car.position.set(-304.13,182.4,-22149)
    car.rotation.y=1.9
    car.pose(3.13,.124,.045,-.06,.036,.13,.8)
    car.updateMatrixWorld()
    const {x,y,z,w}=cabinMotion.value,angle=-.124*[9.52,7.37,10.8][id]
    near(x,Math.cos(angle));near(y,Math.sin(angle))
    assert.ok(z<0&&z>=-.014&&w>0&&w<=.013)
    const transform=car.shell.matrixWorld
    const ray=entry(new Point(0,1.12,-4),visor).behind
    const p=ray.origin.clone().applyMatrix4(transform),target=visor.clone().applyMatrix4(transform)
    const direction=aim(p,target).direction
    direction.transformDirection(new Matrix4().extractRotation(transform).transpose())
    near(ray.direction.distanceTo(direction),0,1e-8)
    car.pose(0,0,0,0,0,0,0)
    assert.ok(cabinMotion.value.equals(new Vector4(1,0,0,0)))
    panel.dispose()
    car.material.dispose()
  })
}
test('Traffic and mirror geometry keep their original inexpensive glazing path',async()=>{
  const prior=globalThis.fetch
  globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
  try{
    for(let id=0;id<6;id++){
      const car=new Motor(await vehicleData(id,true),{},common,0)
      assert.equal(car.params.cabinMotion,undefined)
      assert.equal(car.updateCabin,undefined)
      assert.equal(car.material.defines.LITE,1)
      car.material.dispose()
    }
  }finally{globalThis.fetch=prior}
})
