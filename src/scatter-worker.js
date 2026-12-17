import {scatter} from './scatter.js'
import {roadData} from './road.js'
import {CHUNK,setRouteMode} from './route.js'
import {casters,soilTile} from './soil.js'

const supports=new Map()
function keep(index,items){
  if(!supports.has(index))supports.set(index,casters(items))
  return supports.get(index)
}

if(typeof self!=='undefined')self.onmessage=({data:message})=>{
  if(message.kind==='route'){
    setRouteMode(message.world,message.straight)
    supports.clear()
  }else if(message.kind==='soil'){
    const {index}=message
    const result=soilTile(index,k=>supports.get(k)??keep(k,scatter(k)))
    self.postMessage({kind:message.kind,index,data:result},[result.pixels.buffer])
  }else if(message.kind==='grove'){
    const {index}=message
    const result=scatter(index)
    for(const k of supports.keys())if(Math.abs(k-index)>12)supports.delete(k)
    keep(index,result)
    self.postMessage({kind:message.kind,index,data:result},[result.buffer])
  }else{
    const {kind,index}=message
    const result=roadData(index*CHUNK)
    const buffers=[]
    for(const {packet} of result)for(const value of Object.values(packet)){
      if(ArrayBuffer.isView(value))buffers.push(value.buffer)
    }
    self.postMessage({kind,index,data:result},buffers)
  }
}
