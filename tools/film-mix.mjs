// Use the original score and the actual frame-by-frame movement of the car.
// Preview uses sound metadata from 'node tools/film-plan.mjs' before picture lock.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {audioSource,directory,ff,level,music,takes} from './film-common.mjs'
import {FPS,frames,scoreIn} from './film-plan.mjs'
import {renderStem,wave24} from './film-sfx.mjs'

const source=audioSource()
const name=process.argv[2]||'preview',dir=directory(name)
const preview=name==='preview'
const captures=preview?[]:takes(dir)
const telemetry=preview?JSON.parse(readFileSync('temp/film/plan.json')):captures.flatMap(t=>t.sound)
const signature=createHash('sha256').update(JSON.stringify(telemetry)).digest('hex')
const file=x=>join(dir,x)
const stem=file('road.wav'),sum=file('sum.f32'),master=file('master.wav')
const sampleRate=48000,seconds=frames/FPS,count=seconds*sampleRate
const effects=renderStem(telemetry)
writeFileSync(stem,wave24(effects))
console.log('Engine, cabin, contact and landscape',effects.stats)
function decoded(path,filters,head=0){
  const res=ff(['-ss',String(head),'-i',path,'-vn','-sn','-af',
    ['aresample=48000:filter_size=64','atrim=end_sample='+count,...filters].join(','),
    '-ac','2','-f','f32le','pipe:1'])
  assert.equal(res.stdout.length,count*2*4)
  return new Float32Array(res.stdout.buffer,res.stdout.byteOffset,count*2)
}
const musicPCM=decoded(source,['highpass=f=23'],scoreIn)
const roadPCM=decoded(stem,['highpass=f=32','equalizer=f=453:t=o:w=1.54:g=-1.85',
  'equalizer=f=1240:t=o:w=1.65:g=-1.66','equalizer=f=2490:t=o:w=1.24:g=-1.13'])
// Manual rides in dB. Give the ignition, shifts, the rail-side microphone
// and the gallery its own space. Protect the score's ending at 28.296 s.
function envelope(points){
  let j=0
  return t=>{
    while(j+2<points.length&&points[j+1][0]<t)j++
    const [a,y]=points[j],[b,z]=points[j+1]
    const f=Math.max(0,Math.min(1,(t-a)/(b-a)))
    return 10**((y+(z-y)*f*f*(3-2*f))/20)
  }
}
function smooth(a,b,t){
  const u=Math.max(0,Math.min(1,(t-a)/(b-a)))
  return u*u*(3-2*u)
}
const scoreLevel=envelope([
  [0,-5.7],[.78,-4.8],[1.35,-2.14],[2.28,-2.42],[3.38,-3.8],[4.63,-2.55],
  [5.06,-2.15],[8.56,-2.15],[9.24,-3.53],[10.06,-2.31],[12.1,-2.38],
  [12.98,-4.99],[13.62,-3.58],[14.28,-1.81],[16.29,-2.04],[17.22,-2.93],
  [18.19,-3.45],[19.9,-2.38],[23.25,-2.16],[23.86,-3.29],[24.49,-2.2],
  [26.11,-2.08],[27.87,-1.36],[28.42,-.97],[30,-.97]
])
const roadLevel=envelope([
  [0,1.44],[.45,1.69],[1.61,.62],[2.42,-1.12],[3.65,-2.13],[4.72,-3.16],
  [5.48,-5.92],[6.26,-6.69],[6.58,-5.22],[8.59,-5.62],[8.86,-1.12],
  [9.47,-.36],[10.33,-2.29],[11.52,-2.56],[12.17,-.55],[13.02,1.24],
  [13.5,-.51],[14.49,-3.1],[16.49,-3.36],[16.86,-6.72],[17.88,-4.99],
  [18.32,-2.26],[19.31,-3.4],[20.15,-3.73],[20.61,-5.37],[22.97,-4.53],
  [23.49,-2.44],[24.24,-1.71],[24.74,-3.38],[25.76,-4.29],[26.92,-5.22],
  [27.9,-10.51],[28.43,-19.02],[29.24,-32],[30,-60]
])
const bus=new Float32Array(count*2)
for(let i=0;i<count;i++){
  const t=i/sampleRate
  const musicGain=scoreLevel(t)*smooth(.036,1.055,t)*smooth(30,28.853,t)
  const roadGain=roadLevel(t)*smooth(29.49,28.281,t)
  for(let j=2*i;j<2*i+2;j++)bus[j]=musicPCM[j]*musicGain+roadPCM[j]*roadGain
}
writeFileSync(sum,Buffer.from(bus.buffer))
const pcm=['-f','f32le','-ar',String(sampleRate),'-ac','2']
const input=level(sum,pcm)
const gain=-14.03-input.lufs
const filters=['volume='+gain.toFixed(5)+'dB','aresample=192000',
  'alimiter=limit=0.821:attack=4:release=92:level=0:latency=1',
  'aresample=48000','apad=whole_len='+count,'atrim=end_sample='+count]
ff([...pcm,'-i',sum,'-af',filters.join(','),'-c:a','pcm_s24le',master])
const output=level(master)
const report={source:music.source,hash:music.hash,scoreIn,seconds,sampleRate,frames,signature,
  pictures:captures[0]?.revision,effects:effects.stats,input,gain,output}
writeFileSync(file('mix.json'),JSON.stringify(report,null,2))
console.log('Pre-master',input,'Gain',gain.toFixed(2),'Final',output)
assert(Math.abs(output.lufs+14)<.51&&output.truePeak<=-1.28)
