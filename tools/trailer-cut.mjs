// The last camera keeps moving through the title. All timing is in pictures.
// The unbranded export keeps the unmodified final take until the last dissolve.
export const endStrip={start:2294,attack:19,release:16,y:358}
export const commonVideo=[
  'settb=expr=1/60','setpts=N',
  'scale=iw:ih:in_range=full:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int+full_chroma_inp',
  'format=yuv420p','setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709'
]
export function filmGraph(count,branded=false,head=0){
  const video=[...commonVideo]
  if(!head)video.push('fade=in:s=0:n=12')
  if(!branded){
    video.push('fade=out:s='+(count-41)+':n=39')
    return '[0:v]'+video.join(',')+'[picture]'
  }
  const {start,attack,release,y}=endStrip
  const on=start-head
  if(on<0||on>count-attack-release)throw Error('End title outside picture')
  video.push('fade=out:s='+(on-16)+':n='+(count-on+8))
  const brand=['format=yuva420p','settb=expr=1/60','setpts=N',
    'fade=in:s=0:n='+attack+':alpha=1','fade=out:s='+(count-on-release-2)+':n='+release+':alpha=1',
    'setpts=PTS+'+on]
  return '[0:v]'+video.join(',')+'[take];[2:v]'+brand.join(',')+'[mark];'+
    '[take][mark]overlay=x=(main_w-overlay_w)/2:y='+y+':format=yuv420:eof_action=pass:repeatlast=0,'+
    'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709[picture]'
}
