import {createCanvas,loadImage} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'
for(const [sheet,keys] of [['south',['coast','temple',null]],['west',['bridge','heritage',null]]]){
 const source=await loadImage('film/'+sheet+'.png')
 for(const [i,key] of keys.entries()){
  if(!key)continue
  const c=createCanvas(1254,410)
  c.getContext('2d').drawImage(source,0,-(418*i+4))
  writeFileSync('web/films/'+key+'.webp',c.toBuffer('image/webp',93))
 }
}
const train=await loadImage('film/emu.png')
const c=createCanvas(2172,724)
c.getContext('2d').drawImage(train,0,0)
writeFileSync('web/films/emu.webp',c.toBuffer('image/webp',96))

// Repeating ballast, sleepers, sunlight on the rails and motion streaks.
const bed=createCanvas(1440,88),b=bed.getContext('2d')
let seed=5436
const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647}
b.fillStyle='#3b3331';b.fillRect(0,0,1440,88)
for(let n=0;n<32000;n++){
 const v=30+rand()*97
 b.fillStyle='rgba('+v+','+(v*.91)+','+(v*.83)+',.65)'
 b.fillRect(rand()*1440,rand()*88,1+rand()*11,1+rand()*2)
}
for(let x=0;x<1440;x+=36){
 b.fillStyle='#302924';b.fillRect(x,0,19,18)
 b.fillStyle='#928676';b.fillRect(x,0,18,14)
 b.fillStyle='#5b524d';b.fillRect(x,9,18,5)
}
for(const [y,col,h] of [[0,'#ded4c9',2],[2,'#412c24',5],[7,'#170f0c',2],[22,'#201c1a',8],[22,'#948882',2]]){
 b.fillStyle=col;b.fillRect(0,y,1440,h)
}
writeFileSync('web/films/track.webp',bed.toBuffer('image/webp',85))
