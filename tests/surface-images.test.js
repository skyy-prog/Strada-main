import assert from 'node:assert/strict'
import test from 'node:test'
import {SRGBColorSpace,Texture,TextureLoader} from 'three'
import {SurfaceImages,handheld,mipSize} from '../src/surface-images.js'
import {renderPixelCap,profiles} from '../src/fidelity.js'
import {fetchMaps} from '../src/light.js'

test('Only handheld Auto and Low cap the offscreen buffers below their desktop preset',()=>{
  assert.deepEqual(profiles.map(p=>renderPixelCap(p,false)),profiles.map(p=>p.pixels))
  assert.deepEqual(profiles.map(p=>renderPixelCap(p,true)),[1280000,960000,...profiles.slice(2).map(p=>p.pixels)])
})

test('Phone profiles leave signs, paint, road texture and instrument art intact',()=>{
  assert.equal(handheld(false,375,812),false)
  assert.equal(handheld(true,844,390),true)
  assert.equal(handheld(true,390,844),true)
  assert.equal(handheld(true,1400,1024),false)
  assert.deepEqual(mipSize('luce.webp',6144,1536,true,8192),[3072,768])
  assert.deepEqual(mipSize('villages.webp',3072,3072,true,8192),[1536,1536])
  assert.deepEqual(mipSize('aretes.webp',8192,768,false,8192),[8192,768])
  assert.deepEqual(mipSize('aretes.webp',8192,768,false,4096),[4096,384])
  assert.deepEqual(mipSize('asphalt_03_diff_2k.jpg',2048,2048,true,8192),[1024,1024])
  assert.deepEqual(mipSize('asphalt_03_nor_gl_2k.jpg',2048,2048,true,8192),[1024,1024])
  for(const name of ['beads.png','signs','cockpit','weather.png','botany.webp']){
    assert.deepEqual(mipSize(name,1536,1536,true,8192),[1536,1536])
  }
})

test('Bundled PBR albedo maps use sRGB while the asphalt normal stays linear',async t=>{
  const original=TextureLoader.prototype.loadAsync
  t.after(()=>{TextureLoader.prototype.loadAsync=original})
  const loaded=[]
  TextureLoader.prototype.loadAsync=async path=>{
    loaded.push(path)
    return new Texture({})
  }
  const names=[
    'asphalt_03_diff_2k.jpg','asphalt_03_nor_gl_2k.jpg',
    'grass_ground_diff_1k.jpg','rock_ground_02_diff_1k.jpg'
  ]
  const maps=await fetchMaps(names)
  assert.deepEqual(loaded,names.map(name=>'./surface/'+name))
  assert.equal(maps.asphalt_03_diff_2k.value.colorSpace,SRGBColorSpace)
  assert.equal(maps.asphalt_03_nor_gl_2k.value.colorSpace,'')
  assert.equal(maps.grass_ground_diff_1k.value.colorSpace,SRGBColorSpace)
  assert.equal(maps.rock_ground_02_diff_1k.value.colorSpace,SRGBColorSpace)
})

test('Upgrading an existing handheld source keeps the texture reference and frees its previous storage',async t=>{
  const previous=globalThis.createImageBitmap
  t.after(()=>{if(previous)globalThis.createImageBitmap=previous;else delete globalThis.createImageBitmap})
  const image={width:6144,height:1536}
  let closed=0,invalidated=0,disposed=0
  globalThis.createImageBitmap=async (original,flags)=>{
    assert.equal(original,image)
    assert.equal(flags.imageOrientation,'flipY')
    assert.equal(flags.premultiplyAlpha,'none')
    return {width:flags.resizeWidth,height:flags.resizeHeight,close:()=>closed++}
  }
  const bank=new SurfaceImages(true,0,8192,()=>invalidated++,{loadAsync:async()=>image})
  const texture=await bank.load('luce.webp')
  texture.addEventListener('dispose',()=>disposed++)
  assert.equal(texture.image.width,3072)
  assert.equal(texture.flipY,false)
  bank.select(4);clearTimeout(bank.timer);await bank.refresh()
  assert.equal(texture.image,image)
  assert.equal(texture.flipY,true)
  assert.equal(closed,1)
  assert.equal(invalidated,1)
  assert.equal(disposed,1)
  bank.select(1);clearTimeout(bank.timer);await bank.refresh()
  assert.equal(texture.image.width,3072)
  assert.equal(disposed,2)
  bank.source.loadAsync=async()=>{throw Error('offline')}
  bank.select(2);clearTimeout(bank.timer);await bank.refresh()
  assert.equal(texture.image.width,3072)
  assert.equal(closed,1)
  assert.equal(disposed,2)
})
