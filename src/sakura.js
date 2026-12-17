import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {asset,binary} from './asset.js'

const lodFiles=[
  './models/sakura-lod0.glb',
  './models/sakura-lod1.glb',
  './models/sakura-lod2.glb'
]

export async function loadSakuraTrees(renderer){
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
    return await Promise.all(lodFiles.map(async path=>{
      const response=await binary(path)
      if(!response.ok)throw Error(`Could not load ${path} (${response.status})`)
      const gltf=await loader.parseAsync(await response.arrayBuffer(),'')
      gltf.scene.updateMatrixWorld(true)
      const parts=[]
      gltf.scene.traverse(object=>{
        if(!object.isMesh)return
        parts.push({
          name:object.name,geometry:object.geometry,material:object.material,
          transform:object.matrixWorld.clone()
        })
      })
      if(!parts.length)throw Error(`No tree meshes were found in ${path}`)
      return parts
    }))
  }finally{
    ktx2.dispose()
  }
}

export function lightSakuraMaterial(material,u){
  for(const item of Array.isArray(material)?material:[material]){
    if(item.userData.sakuraLighting)continue
    item.userData.sakuraLighting=true
    item.onBeforeCompile=shader=>{
      shader.uniforms.sakuraSun=u.sun
      shader.uniforms.sakuraKey=u.keyLight
      shader.uniforms.sakuraBounce=u.bounce
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>',`#include <common>
          uniform vec3 sakuraSun,sakuraKey,sakuraBounce;`)
        .replace('#include <opaque_fragment>',`
          vec3 sakuraNormal=normalize(normal);
          vec3 sakuraLight=normalize(mat3(viewMatrix)*sakuraSun);
          float sakuraDiffuse=max(0.,dot(sakuraNormal,sakuraLight));
          outgoingLight+=diffuseColor.rgb*(sakuraBounce*.72+sakuraKey*(.12+.72*sakuraDiffuse));
          #include <opaque_fragment>`)
    }
    item.customProgramCacheKey=()=> 'strada-sakura-light-v1'
  }
}
