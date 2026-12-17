// Decode and inspect all the pictures in each shot, before or after grading.
// Never substitute repeated frames or optical flow. Flag discontinuities for review.
import {join,resolve} from 'node:path'
import {writeFileSync,mkdirSync} from 'node:fs'
import {open} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import assert from 'node:assert/strict'
const ensemble=process.argv.includes('--trailer')
const helpers=await import(ensemble?'./trailer-common.mjs':'./film-common.mjs')
const {directory,probe,ff,movie,music,level}=helpers
const take=ensemble?helpers.checkedTake:helpers.take
const {shots,frames,FPS,actionCuts=[],contactFrame}=await import(ensemble?'./trailer-plan.mjs':'./film-plan.mjs')
const name=process.argv[2],args=process.argv.slice(3).filter(s=>!s.startsWith('--'))
const review=process.env.QC_REVIEW||(ensemble?'review40':'review')
const final=name==='master'
const dir=directory(final?review:name)
const target=final?resolve(args[0]||'media/'+movie):null
const work=shots.filter(s=>final||!args.length||args.includes(s.name))
assert.ok(work.length)
const w=176,h=99,n=w*h
function stream(file,count){
  const rgb=ff(['-i',file,'-an','-sn','-vf','scale='+w+':'+h+':flags=area,format=gray',
    '-fps_mode','passthrough','-pix_fmt','gray','-threads','1','-f','rawvideo','pipe:1']).stdout
  assert.equal(rgb.length,count*n)
  return rgb
}
function percentile(values,p){
  const sorted=[...values].sort((a,b)=>a-b)
  return sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]
}
const fmt=x=>+x.toFixed(3)
function inspect(data,shot){
  const rows=[]
  let prev
  for(let i=0;i<shot.length;i++){
    const f=data.subarray(i*n,(i+1)*n)
    assert.equal(f.length,n)
    let sum=0,squares=0,delta=0,high=0,low=0
    for(let k=0;k<n;k++){
      const v=f[k]
      sum+=v;squares+=v*v
      if(prev)delta+=Math.abs(v-prev[k])
      if(v<=1)low++
      if(v>=254)high++
    }
    const avg=sum/n,sd=Math.sqrt(Math.max(0,squares/n-avg*avg))
    const row={frame:shot.frame+i,luma:fmt(avg),sd:fmt(sd),low:fmt(low/n),high:fmt(high/n),delta:fmt(delta/n)}
    if(!final||row.frame>=13&&row.frame<=frames-42){
      assert.ok(avg>4&&avg<239&&sd>4,'Invalid light '+JSON.stringify(row))
      assert.ok(!prev||delta>0,'Repeated frame '+row.frame)
    }
    rows.push(row)
    prev=f
  }
  const motion=rows.slice(1).map(r=>r.delta)
  const luma=rows.map(r=>r.luma)
  const outliers=[]
  for(let i=3;i<rows.length-2;i++){
    const local=rows.slice(i-3,i+4).filter(r=>r!==rows[i])
    const baseline=percentile(local.map(r=>r.delta),.5)
    if(rows[i].delta>Math.max(.18,baseline)*2.1||
       Math.abs(rows[i].luma-rows[i-1].luma)>7)outliers.push(rows[i].frame)
  }
  const stats={shot:shot.name,count:shot.length,min:Math.min(...luma),max:Math.max(...luma),
    typical:percentile(motion,.5),p99:percentile(motion,.99),jump:Math.max(...motion),outliers}
  console.log(JSON.stringify(stats))
  return {stats,rows}
}
let source,report={shots:[]}
if(ensemble)Object.assign(report,{cuts:[...shots.map(s=>s.frame),...actionCuts].sort((a,b)=>a-b),contactFrame})
if(final){
  const probeData=probe(target,['-count_packets'])
  const {streams,format}=probeData
  assert.equal(streams.length,2)
  const [v,a]=streams
  assert.equal(v.width,1920);assert.equal(v.height,1080)
  assert.equal(v.avg_frame_rate,FPS+'/1')
  assert.equal(v.r_frame_rate,FPS+'/1')
  assert.equal(v.pix_fmt,'yuv420p')
  for(const param of ['color_space','color_transfer','color_primaries'])assert.equal(v[param],'bt709')
  assert.equal(v.codec_name,'h264')
  assert.equal(v.nb_read_packets,String(frames))
  assert.equal(a.codec_name,'aac')
  assert.equal(a.channels,2)
  assert.equal(+a.sample_rate,48000)
  for(const asset of [v,a,format]){
    assert(Math.abs(+asset.start_time)<.0001)
    assert(Math.abs(+asset.duration-frames/FPS)<.001)
  }
  for(const s of [music.line,music.source,music.license,music.changes])assert(format.tags.comment.includes(s))
  // Match presentation timestamps in display order, independent of B-frames.
  const packets=probe(target,['-select_streams','v:0','-show_packets','-show_entries','packet=pts_time,flags']).packets
  if(ensemble){
    const keys=new Set(packets.filter(p=>p.flags?.includes('K')).map(p=>Math.round(Number(p.pts_time)*FPS)))
    for(const frame of report.cuts)assert(keys.has(frame),'Missed keyframe at cut '+frame)
  }
  const pts=packets.map(v=>+v.pts_time).sort((a,b)=>a-b)
  assert.equal(pts.length,frames)
  const error=Math.max(...pts.map((v,i)=>Math.abs(i/FPS-v)))
  assert(error<.000001)
  const fd=await open(target,'r'),head=Buffer.alloc(1048576)
  try{await fd.read(head)}finally{await fd.close()}
  assert(head.indexOf('moov')>0&&head.indexOf('mdat')>head.indexOf('moov'))
  const hash=createHash('sha256')
  for await(const buf of createReadStream(target))hash.update(buf)
  const audio=level(target)
  assert(Math.abs(audio.lufs+14)<.7&&audio.truePeak<=-1)
  Object.assign(report,{frames,duration:+format.duration,width:v.width,height:v.height,rate:v.avg_frame_rate,
    timeError:error,audio,sha256:hash.digest('hex'),bytes:+format.size,comment:format.tags.comment})
  console.log(report)
  source=stream(target,frames)
}
for(const shot of work){
  const full=final?null:take(dir,shot)
  const data=final?source.subarray(n*shot.frame,n*(shot.last+1)):stream(full.file,shot.length)
  const reseen=inspect(data,shot)
  report.shots.push(reseen.stats)
  const stats=join(dir,shot.name+'.qc.json')
  writeFileSync(stats,JSON.stringify(reseen))
  if(process.env.SHEETS){
    const folder=join(dir,'proofs')
    mkdirSync(folder,{recursive:true})
    const keys=[.03,.22,.41,.615,.79,.939].map(t=>Math.round(t*(shot.length-1))+(final?shot.frame:0))
    const sr='select='+keys.map(k=>'eq(n\\,'+k+')').join('+')+
      ',scale=512:288:flags=lanczos,tile=3x2:padding=3:color=0x100F0F'
    ff(['-i',target||full.file,'-vf',sr,'-frames:v','1','-threads','1',join(folder,shot.name+'.png')])
  }
}
if(final)writeFileSync(join(dir,'verification.json'),JSON.stringify(report,null,2))
