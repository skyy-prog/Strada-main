// An original reference drive using the in-game cruise controller with
// no other traffic. Rebuild after substantial changes to the route.
import {Drive,TICK} from '../src/drive.js'
import {Recorder,GhostLine} from '../src/trial.js'
import {timeStr} from '../src/route.js'
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
let hits=0
const s=new Drive(k=>{if(k==='impact')hits++})
s.trafficEnabled=false;s.weather=0;s.reset()
s.toggleCruise()
const recorder=new Recorder(s)
for(let i=0;i<1800/TICK&&!s.finished;i++){
  s.tick()
  recorder.tick(s)
}
assert(s.finished)
assert.equal(hits,0)
const bytes=recorder.bytes(s.carId),line=new GhostLine(bytes)
assert(Math.abs(line.duration-s.timing)<.001)
console.log(timeStr(line.duration),line.n,'poses',s.sectorTimes.map(timeStr))
await writeFile('public/models/pace.bin',bytes)
