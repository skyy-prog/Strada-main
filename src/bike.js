import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {asset,binary} from './asset.js'
import {BIKE_ID,colours,Motor} from './motor.js'

export async function loadBikeModel(renderer){
  const manager=new T.LoadingManager()
  manager.setURLModifier(url=>{
    if(url.endsWith('basis_transcoder.js'))return asset('./libs/basis/basis_transcoder.js')
    if(url.endsWith('basis_transcoder.wasm'))return asset('./libs/basis/basis_transcoder.wasm')
    return url
  })
  const ktx2=new KTX2Loader(manager)
  ktx2.setTranscoderPath('./libs/basis/')
  ktx2.detectSupport(renderer)
  const loader=new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  loader.setKTX2Loader(ktx2)
  try{
    const response=await binary('./models/sport-motorcycle-lod0.glb')
    if(!response.ok)throw Error(`Could not load sport motorcycle model (${response.status})`)
    const gltf=await loader.parseAsync(await response.arrayBuffer(),'')
    if(!gltf.scene.getObjectByName('wheel_F')||!gltf.scene.getObjectByName('wheel_R'))
      throw Error('Sport motorcycle model is missing its wheel nodes')
    return gltf.scene
  }finally{
    ktx2.dispose()
  }
}

function lightMaterial(material,u){
  material.onBeforeCompile=shader=>{
    shader.uniforms.bikeSun=u.sun
    shader.uniforms.bikeKey=u.keyLight
    shader.uniforms.bikeBounce=u.bounce
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        uniform vec3 bikeSun,bikeKey,bikeBounce;`)
      .replace('#include <opaque_fragment>',`
        vec3 bikeNormal=normalize(normal);
        vec3 bikeLight=normalize(mat3(viewMatrix)*bikeSun);
        float bikeDiffuse=max(0.,dot(bikeNormal,bikeLight));
        outgoingLight+=diffuseColor.rgb*(bikeBounce*.72+bikeKey*(.12+.72* bikeDiffuse));
        #include <opaque_fragment>`)
  }
  material.customProgramCacheKey=()=> 'strada-superbike-light-v1'
}

export class BikeMotor extends Motor{
  constructor(data,u,lib,tint,sharedLayout,source){
    super(data,u,lib,tint,sharedLayout)
    this.isBike=true
    this.data={...this.data,id:BIKE_ID,label:'Veloce R'}
    this.shell.name='Veloce R | collision proxy'
    this.shell.visible=false
    for(const wheel of this.rims)wheel.visible=false
    this.updateAero=()=>{}
    this.cover=null
    this.light=u
    this.bikeLean=new T.Group()
    this.bikeLean.name='Veloce R | lean and suspension'
    this.bikeLean.rotation.z=0
    this.model=new T.Group()
    this.model.name='CC0 sport motorcycle | model space'
    this.model.rotation.y=Math.PI
    this.bikeLean.position.y=.62
    this.model.position.y=-.62
    this.bikeLean.add(this.model)
    this.add(this.bikeLean)
    this.wheelF=null
    this.wheelR=null
    this.fork=null
    this.kickstand=null
    this.lightMaterials=[]
    this.paintMaterials=[]
    const materials=new Map()
    this.model.add(source.clone(true))
    this.model.traverse(object=>{
      if(!object.isMesh)return
      object.castShadow=true
      object.receiveShadow=true
      const replace=material=>{
        let clone=materials.get(material)
        if(!clone){
          clone=material.clone()
          lightMaterial(clone,u)
          materials.set(material,clone)
          if(clone.name.startsWith('sport-motorcycle_body'))this.paintMaterials.push(clone)
          if(clone.name==='red')this.lightMaterials.push(['brake',clone])
          if(clone.name==='lamp')this.lightMaterials.push(['headlamp',clone])
        }
        return clone
      }
      object.material=Array.isArray(object.material)?
        object.material.map(replace):replace(object.material)
    })
    this.wheelF=this.model.getObjectByName('wheel_F')
    this.wheelR=this.model.getObjectByName('wheel_R')
    this.fork=this.model.getObjectByName('fork')
    this.kickstand=this.model.getObjectByName('kickstand')
    this.wheelFRest=this.wheelF.quaternion.clone()
    this.wheelRRest=this.wheelR.quaternion.clone()
    this.forkRest=this.fork.quaternion.clone()
    this.forkHeight=this.fork.position.y
    this.spin=new T.Quaternion()
    this.steer=new T.Quaternion()
    this.axis=new T.Vector3(1,0,0)
    this.steeringAxis=new T.Vector3(0,1,0)
    this.setPaint(tint)
  }
  setPaint(tint){
    super.setPaint(tint)
    const finish=new T.Color(colours[tint]?.[1]??'#c51f35')
    for(const material of this.paintMaterials){
      material.color.copy(finish)
      material.metalness=.52
      material.roughness=.22
      if('clearcoat' in material){
        material.clearcoat=.82
        material.clearcoatRoughness=.19
      }
    }
  }
  setDesign(){}
  pose(rearWheel,steer,pitch,roll,heave,brake,light,reverse,frontWheel,ride,shutter,bikeLean=0,speed=0){
    super.pose(rearWheel,steer,pitch,roll,heave,brake,light,reverse,frontWheel,ride,shutter)
    this.bikeLean.rotation.set(pitch+heave,0,bikeLean,'XYZ')
    this.steer.setFromAxisAngle(this.steeringAxis,-steer)
    this.fork.quaternion.copy(this.forkRest).multiply(this.steer)
    this.fork.position.y=this.forkHeight+(ride?.wheels[0]?.travel??0)
    this.spin.setFromAxisAngle(this.axis,-frontWheel)
    this.wheelF.quaternion.copy(this.wheelFRest).multiply(this.spin)
    this.spin.setFromAxisAngle(this.axis,-rearWheel)
    this.wheelR.quaternion.copy(this.wheelRRest).multiply(this.spin)
    if(this.kickstand)this.kickstand.visible=Math.abs(speed)<.01
    for(const [kind,material] of this.lightMaterials){
      material.emissiveIntensity=kind==='headlamp'?.78+light*1.35:.52+brake*2.7
      if(kind==='brake'&&reverse)material.emissiveIntensity=.9
    }
  }
}
