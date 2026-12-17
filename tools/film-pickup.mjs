// Conform the first short film with one replacement camera, preserving the
// original RGB takes and never overwriting the first release. Capture the
// new 16-sample 'cambio' in a fresh reel before running this command.
import {existsSync,readFileSync,writeFileSync,linkSync,statSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {shots} from './film-plan.mjs'
import {directory,take,takeFile,takes} from './film-common.mjs'
const base=directory(process.argv[2]||'take1')
const out=directory(process.argv[3]||'take2')
assert.notEqual(base,out)
const cue=shots.find(s=>s.name==='cambio')
const original=takes(base)
const prior=original[cue.index]
const newCabin=take(out,cue)
assert.notEqual(prior.revision,newCabin.revision,'Expected a new version of the interior')
for(const k of ['name','start','count','samples','paint','design','quality'])assert.deepEqual(newCabin[k],prior[k])
const same=JSON.stringify(prior.sound)===JSON.stringify(newCabin.sound)
const stamp=t=>({revision:t.revision,scripts:t.scripts})
const meta={camera:cue.name,start:cue.frame,count:cue.length,base:stamp(prior),pickup:stamp(newCabin),same}
for(const shot of shots){
  if(shot===cue)continue
  for(const ext of ['.mkv','.json']){
    const source=takeFile(base,shot)+ext,dest=takeFile(out,shot)+ext
    if(!existsSync(dest))linkSync(source,dest)
    assert.equal(statSync(source,{bigint:true}).ino,statSync(dest,{bigint:true}).ino,'Different camera file '+shot.name)
  }
}
writeFileSync(join(out,'pickup.json'),JSON.stringify(meta,null,2))
if(same){
  const mix=JSON.parse(readFileSync(join(base,'mix.json')))
  const hash=createHash('sha256').update(JSON.stringify(original.flatMap(t=>t.sound))).digest('hex')
  assert.equal(hash,mix.signature)
  for(const name of ['mix.json','master.wav'])copyFileSync(join(base,name),join(out,name))
}
console.log(meta)
if(!same)console.log('Retake differs in timing. Run film-mix.mjs for the replacement reel.')
