import {createCanvas,loadImage} from '@napi-rs/canvas'
import {once} from 'node:events'
import {localFrame,sceneryFrame} from './motion.js'
import {highlights} from '../stationFilm.js'
const [emu,track,...views]=await Promise.all(['emu','track',...highlights.map(h=>h[0])].map(key=>loadImage('web/films/'+key+'.webp')))
const canvas=createCanvas(1440,480),ctx=canvas.getContext('2d')
for(let i=0;i<views.length*120;i++){
 const t=i/30,k=Math.floor(t/4),a=Math.max(0,(t%4-3.2)/.8),next=(k+1)%views.length
 sceneryFrame(ctx,views[k],t)
 if(a){ctx.globalAlpha=a*a*(3-2*a);sceneryFrame(ctx,views[next],t);ctx.globalAlpha=1}
 const index=a>.5?next:k
 localFrame(ctx,emu,track,t,highlights[index][2],index===2||index===7)
 ctx.save()
 ctx.font='bold 24px sans-serif'
 ctx.shadowColor='#000';ctx.shadowBlur=7
 ctx.fillStyle='#fff';ctx.globalAlpha=1-Math.sin(Math.PI*a)
 ctx.fillText(highlights[index][1],42,51)
 ctx.restore()
 if(!process.stdout.write(canvas.data()))await once(process.stdout,'drain')
}
