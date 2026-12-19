// 1440 x 480 tracking shot. The camera follows the cab while sleepers
// and overhead supports pass at track speed. One period is eight seconds.
export function sceneryFrame(ctx,image,t,offset=0){
 const drift=12*Math.sin(t*Math.PI/4)
 ctx.drawImage(image,-40+drift+offset,0,1520,435)
}
export function localFrame(c,train,bed,t,station,central=false){
 drawRails(c,bed,t)
 drawTrain(c,train,t,station,central)
}
export function drawRails(c,bed,t){
 const speed=t*360
 // The ballast repeats twice per cycle.
 const barrier=c.createLinearGradient(0,378,0,398)
 barrier.addColorStop(0,'#b4aba0');barrier.addColorStop(.18,'#726961');barrier.addColorStop(1,'#423f3e')
 c.fillStyle=barrier;c.fillRect(0,378,1440,20)
 for(let x=-speed%72;x<1440;x+=72){c.fillStyle='#353436';c.fillRect(x,377,3,21)}
 const pos=-Math.floor(speed%1440)
 c.drawImage(bed,pos,398);c.drawImage(bed,pos+1440,398)
 c.save()
 c.strokeStyle='#211f22b0';c.lineWidth=1.35
 for(let i=-410-speed%720;i<2200;i+=720){
  c.beginPath();c.moveTo(i-720,186);c.quadraticCurveTo(i-360,233,i,186);c.stroke()
  for(let j=1;j<6;j++){
   const a=j/6
   c.fillStyle='#2f3035b0';c.fillRect(i-720+120*j,186+94*a*(1-a),1,44-94*a*(1-a))
  }
  c.beginPath();c.moveTo(i-72,230);c.lineTo(i,180);c.lineTo(i-87,187);c.lineTo(i,208);c.stroke()
  const metal=c.createLinearGradient(i,0,i+8,0)
  metal.addColorStop(0,'#26242a');metal.addColorStop(.5,'#797675');metal.addColorStop(1,'#252326')
  c.fillStyle=metal;c.fillRect(i,161,8,237)
  c.fillStyle='#3a393a';c.fillRect(i-2,175,12,4);c.fillRect(i-2,211,12,3)
  c.fillStyle='#ada799';c.fillRect(i-4,373,16,25)
 }
 c.fillStyle='#28272bc4';c.fillRect(0,230,1440,1.5)
 c.restore()
}
export function drawTrain(c,train,t,station,central){
 c.save()
 const phase=t*Math.PI/4
 // Shadow under the rake.
 const dx=10*Math.sin(phase),nose=953+dx
 const shadow=c.createLinearGradient(0,382,0,408)
 shadow.addColorStop(0,'#08080c00');shadow.addColorStop(.65,'#08080cdb');shadow.addColorStop(1,'#08080c00')
 c.fillStyle=shadow;c.fillRect(0,382,nose-18,26)
 c.translate(nose-2172*.254,218+.45*Math.sin(phase*16))
 c.scale(.254,.254)
 c.imageSmoothingEnabled=true
 // Extend the rake with the centre section of the same carriage.
 function letters(x,y,w){
  c.fillStyle='#872268';c.fillRect(x-w/2,y,w,65)
  c.fillStyle='#f5edea';c.font='bold 52px sans-serif';c.textAlign='center';c.fillText('CR',x,y+49,w-6)
 }
 function carriage(start,end,offset,dy){
  c.save();c.translate(offset,dy)
  c.drawImage(train,start,0,end-start,724,start,0,end-start,724)
  if(central){
   for(const [x,y,w] of [[192,484,53],[635,480,83],[1377,471,94]]){
    if(x>start&&x<end)letters(x,y,w)
   }
   c.fillStyle='#d4cbc4'
   for(const [x,y] of [[520,322],[1260,287]]){
    if(x>start&&x<end){
     c.fillRect(x,y,99,23);c.fillStyle='#24222c';c.font='bold 15px sans-serif'
     c.fillText('CENTRAL RAILWAY',x+47,y+17,96);c.fillStyle='#d4cbc4'
    }
   }
  }
  c.restore()
 }
 for(const offset of [-2710,-1355]){
  carriage(240,1595,offset,16)
  const joint=c.createLinearGradient(offset+1575,0,offset+1610,0)
  joint.addColorStop(0,'#635d54');joint.addColorStop(.55,'#1c1c21');joint.addColorStop(1,'#433f42')
  c.fillStyle=joint;c.fillRect(offset+1575,228,40,367)
  c.fillStyle='#282327';c.fillRect(offset+1575,589,40,44)
 }
 carriage(240,2172,0,0)
 // Dynamic LED destination and division plates.
 c.save()
 c.translate(1838,227);c.rotate(.026)
 c.fillStyle='#191713';c.fillRect(0,0,291,36)
 c.font='bold 28px sans-serif';c.textAlign='center';c.fillStyle='#ffb332'
 c.fillText(station.toUpperCase(),145,28,265)
 c.restore()
 if(central){
  c.textAlign='center'
  c.fillStyle='#f2b31b';c.fillRect(1950,458,115,65)
  c.fillStyle='#722052';c.font='bold 70px sans-serif';c.fillText('CR',2007,514,105)
 }
 c.restore()
}
