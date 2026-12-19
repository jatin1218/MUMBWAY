import React,{useEffect,useRef,useState} from 'react'
import {stationFilm,views} from './stationFilm'
import {drawTrain} from './film/motion'

const src=name=>window.MumbwayFilms?.[name+'.webp']||'./films/'+name+'.webp'
function decode(name){
 const img=new Image()
 img.decoding='async'
 img.src=src(name)
 return img.decode().then(()=>img)
}
let train
export default function Scenery({station='Churchgate',destination='Churchgate',central=false}){
 const stage=useRef(null),coach=useRef(null)
 const [frames,setFrames]=useState([])
 const [idle,setIdle]=useState(false)
 useEffect(()=>{
  let live=true
  const key=stationFilm(station)
  // Keep the last decoded scene until its replacement is ready.
  decode(key).then(img=>{
   if(!live)return
   setFrames(old=>[...old.filter(f=>f.key!==key).slice(-2),{key,img}])
  }).catch(()=>{})
  return ()=>{live=false}
 },[station])
 useEffect(()=>{
  let live=true
  train??=decode('emu')
  train.then(img=>{
   if(!live||!coach.current)return
   const c=coach.current.getContext('2d')
   if(!c)return
   c.clearRect(0,0,990,202)
   c.save();c.translate(0,-214)
   drawTrain(c,img,0,destination,central)
   c.restore()
  }).catch(()=>{train=null})
  return ()=>{live=false}
 },[central,destination])
 useEffect(()=>{
  let inView=true
  const update=()=>setIdle(document.hidden||!inView)
  const observer=window.IntersectionObserver&&new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;update()})
  observer?.observe(stage.current)
  document.addEventListener('visibilitychange',update)
  return ()=>{observer?.disconnect();document.removeEventListener('visibilitychange',update)}
 },[])
 return <div className={'trainFilm'+(idle?' idle':'')} ref={stage} role="img" aria-label={'Mumbai local at '+station+' · '+(views[station]?.[1]||'Mumbai suburban network')}>
  <div className="localStage">
   <div className="skyline">{frames.map(({key,img},i)=><img key={key} src={img.src} alt="" className={i===0?'':'unveil'} onAnimationEnd={()=>setFrames(old=>old.at(-1)?.key===key?old.slice(-1):old)}/>)}</div>
   <div className="rails" style={{backgroundImage:'url('+src('rails')+')'}}/>
   <canvas className="coach" ref={coach} width="990" height="202"/>
  </div>
 </div>
}
