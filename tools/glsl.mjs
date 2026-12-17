// Optional CPU syntax and link check. Uses Khronos glslangValidator with
// the GLSL ES 3 prefix used by the Three.js ShaderMaterial programs.
// No web page, graphics driver, frame buffer or image decoder is used.
import {mkdir,readFile,writeFile,access} from 'node:fs/promises'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import * as T from 'three'
import {LightRig,common,makeSky} from '../src/light.js'
import {crinaleMaterial} from '../src/crinale.js'
import {habitatData} from '../src/nature.js'
import {Riva} from '../src/riva.js'
import {cockpitShaders} from '../src/cockpit.js'
import {meadowMaterial} from '../src/meadow.js'
import {argineMaterial} from '../src/argine.js'
import {plantMaterials} from '../src/vegetation.js'
import {surfaceMaterials} from '../src/surface.js'
import {Motor,vehicleData} from '../src/motor.js'
import {loadObservatory} from '../src/osservatorio.js'
import {loadTiming} from '../src/cronometro.js'
import {PanelDamage} from '../src/damage.js'
import {Optics} from '../src/optics.js'
import {Rival} from '../src/rival.js'
import {loadForte} from '../src/forte.js'
import {loadCascata} from '../src/cascata.js'
import {loadSprigs} from '../src/sprigs.js'
import {loadIvy} from '../src/ivy.js'
import {loadSottobosco} from '../src/sottobosco.js'
import {loadWings} from '../src/wings.js'
import {loadPorto} from '../src/porto.js'
import {loadStella} from '../src/stella.js'
import {loadBasin} from '../src/basin.js'
import {loadLampGlass} from '../src/lamp-glass.js'
import {loadTunnels} from '../src/tunnels.js'
import {loadFunivia} from '../src/funivia.js'
import {loadBridges} from '../src/bridges.js'
import {loadVillages} from '../src/villages.js'
import {Leaves} from '../src/leaves.js'
import {Rainfall} from '../src/weather.js'
import {ContactTrails} from '../src/contact-trails.js'
import {CrashFX} from '../src/crash-fx.js'

const local='temp/glsl/node_modules/glslang-validator-prebuilt-predownloaded/bin/glslangValidator.exe'
const program=process.env.GLSLANG_VALIDATOR||(await access(local).then(()=>path.resolve(local)).catch(()=>null))||'glslangValidator'
const root='temp/glsl/programs'
await mkdir(root,{recursive:true})
const prefix=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
precision highp sampler2DShadow;
#define highp_float highp
#define texture2D texture
#define textureCube texture
#define texture2DLodEXT textureLod
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
uniform bool isOrthographic;
`
const vs=prefix+`#define attribute in
#define varying out
uniform mat4 modelMatrix, modelViewMatrix, projectionMatrix;
uniform mat3 normalMatrix;
in vec3 position;
in vec3 normal;
in vec2 uv;
in mat4 instanceMatrix;
in vec3 instanceColor;
`
const fs=prefix+`#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
`
let errors=0
const seen=new Set(),done=[]
// Expand the small counted-loop pragma used by Three.js before validation.
function expand(code){
  const pragma=/#pragma unroll_loop_start\s*for\s*\(\s*int i\s*=\s*(\d+);\s*i\s*<\s*(\d+);\s*i\s*\+\+\s*\)\s*\{([\s\S]*?)\}\s*#pragma unroll_loop_end/g
  return code.replace(pragma,(_,start,end,body)=>Array.from({length:+end-start},(_,i)=>
    body.replaceAll('UNROLLED_LOOP_INDEX',String(+start+i)).replace(/\[\s*i\s*\]/g,'['+(+start+i)+']')).join('\n'))
}
async function verify(id,m){
  if(!m?.isShaderMaterial)return
  let flags=Object.entries(m.defines||{}).map(([k,v])=>'#define '+k+' '+v+'\n').join('')
  if(m.vertexColors)flags+='#define USE_COLOR 1\n'
  const vert=vs+flags+(m.vertexColors?'in vec3 color;\n':'')+expand(m.vertexShader)
  const frag=fs+flags+expand(m.fragmentShader)
  const token=vert+'|'+frag
  if(seen.has(token))return
  seen.add(token)
  const base=path.join(root,id)
  await writeFile(base+'.vert',vert)
  await writeFile(base+'.frag',frag)
  const r=spawnSync(program,['-l',base+'.vert',base+'.frag'],{encoding:'utf8',windowsHide:true})
  if(r.error)throw r.error
  if(r.status!==0){
    console.error(id,r.stdout,r.stderr)
    errors++
  }else done.push(id)
}
async function group(id,obj){
  const list=new Set()
  obj.traverse(mesh=>{if(mesh.material)list.add(mesh.material)})
  let i=0
  for(const mat of list)await verify(id+i++,mat)
}
globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
T.TextureLoader.prototype.loadAsync=async()=>new T.Texture()
const u=new LightRig({}).u
u.crashLight={value:new T.Vector4()}
for(const [name,mat] of Object.entries({...plantMaterials(u),...surfaceMaterials(u)}))await verify(name,mat)
await verify('sky',makeSky(u).material)
await verify('meadow',meadowMaterial(u))
await verify('argine',argineMaterial(u))
await verify('crinale',crinaleMaterial(u))
await group('riva',new Riva(await habitatData(),u).root)
for(const [part,glsl] of Object.entries(cockpitShaders))await verify('cabin-'+part,new T.ShaderMaterial(glsl))
const optics=new Optics({},u)
for(const [i,p] of optics.passes.entries())await verify('post'+i,p.material)
for(const [id,lite] of [[0,false],[1,false],[2,true]]){
  const data=await vehicleData(id,lite)
  const car=new Motor(data,u,common,0)
  await verify('coupe'+id,car.material)
  const damage=new PanelDamage(car,null,new T.Vector4())
  await verify('crumpled'+id,damage.material)
  if(lite){
    const ghost=new Rival(new T.Scene(),[data])
    ghost.create(0)
    await verify('rival',ghost.overlay)
  }
}
const scene=new T.Scene()
new ContactTrails(scene,u)
new Rainfall(scene,u)
new Leaves(scene,u)
new CrashFX(scene,u)
await group('effects',scene)
for(const load of [loadLampGlass,loadSottobosco,loadTiming,loadObservatory,loadCascata,loadSprigs,loadIvy,loadPorto,loadWings,loadForte,loadStella,loadBasin,loadTunnels,loadFunivia,loadBridges,loadVillages]){
  const o=await load(u)
  if(load===loadVillages)o.update(2280)
  await group(load.name,o.root)
}
console.log('GLSL ES 3.00  |  validated',done.length,'shader pairs  |  failures',errors)
console.log(done.join(' '))
if(errors)process.exitCode=1
