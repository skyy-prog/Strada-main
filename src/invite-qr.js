// QR encoder by Kazuhiko Arase (MIT). Encode on the device so the
// invitation is never sent to a QR service. Four clear modules on all sides.
import qrcode from 'qrcode-generator'
export function scanCode(link,label='Scan to join the drive'){
  const qr=qrcode(0,'M')
  qr.addData(link,'Byte')
  qr.make()
  const n=qr.getModuleCount(),size=n+8
  let d=''
  for(let y=0;y<n;y++){
    for(let x=0;x<n;x++){
      if(!qr.isDark(y,x))continue
      const start=x
      while(x+1<n&&qr.isDark(y,x+1))x++
      const length=1+x-start
      d+='M'+(start+4)+' '+(y+4)+'h'+length+'v1h-'+length+'z'
    }
  }
  return '<svg class="scan" role="img" aria-label="'+label+'" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="#091014" d="'+d+'"/></svg>'
}
