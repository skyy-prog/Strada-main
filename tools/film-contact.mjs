// Editorial review of exact captured frames, ordered by frame number.
import {spawnSync} from 'node:child_process'
import {readdirSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const cwd=resolve('temp/film',process.argv[2])
const filter=process.argv.slice(3)
const names=readdirSync(cwd).filter(n=>/^[0-9]{2}-[a-z]+-\d+.png$/.test(n)&&(!filter.length||filter.includes(n.split('-')[1])))
function key(n){return +n.split('-')[2].split('.')[0]}
const columns=Number(process.env.PICKS||3)
const wide=Number(process.env.WIDE||400)
const rows=4
mkdirSync(cwd+'/sheets',{recursive:true})
names.sort((a,b)=>key(a)-key(b))
for(let start=0,k=1;start<names.length;start+=rows*columns,k++){
  const block=names.slice(start,start+rows*columns)
  writeFileSync(cwd+'/takes.txt',block.map(n=>"file '"+n+"'").join('\n'))
  const sequence=columns+'x'+Math.ceil(block.length/columns)
  const filter='scale='+wide+':-2:flags=lanczos,tile='+sequence+':padding=2:color=0x141414'
  const result=spawnSync('ffmpeg',['-nostdin','-v','error','-y','-threads','1','-filter_threads','1','-f','concat','-i','takes.txt','-vf',filter,'-frames:v','1','-threads','1','sheets/'+k+'.png'],{windowsHide:true,cwd,encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
  console.log(k,block.map(key))
}
