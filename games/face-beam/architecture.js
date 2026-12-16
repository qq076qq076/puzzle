import {moduleGeometry} from './models.js'
import * as T from './three.mjs'
import {mobile} from './device.js'

const signs=[
  ['MOTEL','#a63126','#fff4be'],['VINYL','#18222b','#ffb953'],
  ['PACIFIC','#10645e','#fff3d0'],['DINER','#aa3324','#fff5ce'],
  ['MARKET','#233c38','#ffd993'],['UNION STATION','#192d32','#ffdc91']
]

// One shared canvas atlas for the district's storefronts and projecting signs.
export function signAtlas(){
  const canvas=document.createElement('canvas')
  canvas.width=1024
  canvas.height=1024
  const ctx=canvas.getContext('2d')
  signs.forEach(([label,bg,ink],i)=>{
    ctx.save()
    ctx.translate(0,i*128)
    ctx.fillStyle=bg
    ctx.fillRect(0,0,1024,128)
    ctx.strokeStyle=ink
    ctx.lineWidth=3
    ctx.strokeRect(14,10,996,108)
    ctx.fillStyle=ink
    ctx.font='900 88px Arial, sans-serif'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillText(label.split('').join(' '),512,69,950)
    ctx.restore()
  })
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=mobile?1:4
  return map
}

// Depth behind the outer glass: recessed frames, slatted blinds, light and sky.
export function windowMap(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=256
  const ctx=canvas.getContext('2d')
  const sky=ctx.createLinearGradient(0,0,25,256)
  for(const [t,c] of [[0,'#273941'],[.14,'#8ca8b1'],[.49,'#617884'],[.52,'#425661'],[1,'#1d2932']])sky.addColorStop(t,c)
  ctx.fillStyle=sky
  ctx.fillRect(0,0,256,256)
  ctx.fillStyle='#15232b70'
  for(let i=0;i<9;i++)ctx.fillRect(i*32,105+Math.sin(i*5)*37,33,170)
  ctx.fillStyle='#c9d4d842'
  for(let y=10;y<90;y+=7)ctx.fillRect(0,y,256,3)
  ctx.fillStyle='#fff1bf9a'
  ctx.fillRect(28,112,75,4)
  ctx.fillRect(155,112,75,4)
  ctx.strokeStyle='#142029'
  ctx.lineWidth=15
  ctx.strokeRect(0,0,256,256)
  ctx.fillStyle='#1e2a31'
  ctx.fillRect(124,0,8,256)
  ctx.fillRect(0,94,256,6)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  return map
}

export function architecture(add,{cube,stone,plaster}){
  const steel=0x273338,concrete=0xccc3ae,trim=0xe1d8c4
  const pane=new T.BoxGeometry()
  pane.name='window'
  const office=new T.BoxGeometry()
  office.name='office'
  const boards=signs.map((_,i)=>{
    const g=new T.BoxGeometry()
    g.name='sign'
    const uv=g.attributes.uv
    for(let j=0;j<uv.count;j++)uv.setXY(j,.005+.99*uv.getX(j),1-(i+.99-.98*uv.getY(j))/8)
    return g
  })
  function block(x,z,side,row,col,tower,h){
    const id=side*7+row*3+col*2
    const style=id%4
    const brick=style===0 || style===3
    const near=x*x+z*z<=(mobile?26:35)**2
    const far=x*x+z*z>(mobile?34:50)**2
    const level=near?0:far?2:1
    const unit=moduleGeometry('Condenser'+level)
    const door=moduleGeometry('Entrance'+level)
    const wall=tower?0x89999c:brick?(style===0?0xe8c1a8:0xc5b5aa):style===1?0xffe6bc:0xb7d3c6
    const accent=[0x8e352a,0x22625b,0x385666,0xa46632][style]
    const edge=brick?concrete:trim
    add(x,h/2,z,7,h,7,wall,brick&&!tower?stone:plaster,0,true)
    add(x,h,z,7.42,.29,7.42,tower?steel:edge)
    add(x,h+.17,z,6.96,.12,6.96,0x514f49)
    // Parapets, stair bulkhead, condenser cabinets and service pipes.
    for(const k of [-1,1]){
      add(x+k*3.46,h+.37,z,.16,.47,7.08,edge)
      add(x,h+.37,z+k*3.46,6.8,.47,.16,edge)
    }
    add(x+1.7,h+1.16,z-1.35,2.35,1.9,2.8,wall,plaster)
    add(x+1.7,h+2.16,z-1.35,2.56,.18,3,steel)
    if(near){
      add(x+1.5,h+1.1,z+.09,.91,1.72,.08,steel)
      add(x,h+.3,z+1.54,4,.11,.14,0x988474)
    }
    if(unit || near){
      for(let i=0;i<(near?2:1);i++){
        const cz=z-1.5+i*2.25
        if(unit){
          add(x-1.56,h+.68,cz,1,1,1,0xffffff,unit)
          continue
        }
        add(x-1.56,h+.61,cz,1.6,.78,1.79,0x90948f)
        add(x-1.56,h+1.01,cz,1.3,.05,1.27,steel)
        for(let j=-3;j<=3;j++)add(x-1.56+j*.17,h+1.05,cz,.06,.04,1.28,0x878880)
        for(let j=0;j<4;j++)add(x-2.37,h+.4+j*.13,cz,.04,.06,1.47,steel)
      }
    }
    // Both visible elevations use the same local coordinates. Positive depth
    // points out of the building and local X runs along the shopfront.
    for(const left of [false,true]){
      const face=(u,y,d,w,height,depth,color,shape=cube,tilt=0)=>
        add(x+(left?-3.5-d:u),y,z+(left?u:3.5+d),w,height,depth,color,shape,tilt,false,left?-Math.PI/2:0)
      const sign=tower?2:id%5
      face(0,1.63,.05,6.2,2.7,.12,0xa8b7b9,pane)
      face(0,3.1,.18,7.28,.23,.48,steel)
      if(door)face(0,1.445,.21,1,1,1,0xffffff,door)
      if(!far){
        for(const k of [-1,1]){
          face(k*3.2,1.63,.16,.53,2.86,.42,edge)
          if(!door)face(k*.75,1.58,.13,.1,2.61,.14,steel)
          face(k*2,1.58,.12,.07,2.61,.1,steel)
          face(k*1.97,.53,.18,2.36,.49,.27,steel)
          if(!door && near)face(k*.14,1.38,.22,.05,.55,.06,concrete)
        }
        face(0,2.52,.13,6,.1,.15,steel)
        face(0,2.98,.65,6.58,.14,1.4,accent)
        face(0,2.77,1.29,6.56,.55,.13,steel)
        face(0,2.77,1.37,4.2,.53,.04,0xffffff,boards[sign])
      }
      if(tower){
        const tint=[0xb2d8ec,0x8aa6c2,0xd4e4d3,0x98a9b5][style]
        for(let y=4.5;y<h;y+=2.5){
          face(0,y,.06,7,2.09,.15,tint,office)
          face(0,y-1.1,.13,7.3,.24,.35,style%2?edge:steel)
        }
        const segments=Math.ceil((h-3)/7)
        const span=(h-3)/segments
        for(let j=-3;j<=3;j+=far?3:1){
          for(let i=0;i<segments;i++)face(j*1.13,3+(i+.5)*span,.2,j%3?.07:.23,span,.32,style%2?steel:concrete)
        }
        continue
      }
      face(0,h-.32,.12,7.62,.21,.41,accent)
      for(let y=4.6;y<h;y+=2.5){
        for(const k of [-2.12,0,2.12]){
          const tint=(Math.round(y*10)+id+k*100)%7===0?0xffcb8e:0xcedae0
          face(k,y,.06,1.51,1.79,.15,tint,pane)
          if(far)continue
          face(k,y-.93,.14,1.77,.14,.42,edge)
          face(k,y+.96,.1,1.82,.18,.29,edge)
          if(near)for(const s of [-1,1])face(k+.79*s,y,.1,.09,1.8,.2,brick?steel:edge)
        }
        if(!near)continue
        if(brick && left){
          // Steel fire escape with alternating stair runs and safety rails.
          face(0,y-.86,.62,4.5,.13,1.24,steel)
          for(const v of [0,.46])face(0,y+v,1.2,4.52,.06,.07,steel)
          for(let j=-4;j<=4;j++)face(j*.55,y-.18,1.2,.05,1.32,.05,steel)
          if(y+2.5<h){
            const dir=y%5>2?1:-1
            for(const d of [.36,.98])face(0,y+.4,d,3.91,.13,.07,steel,cube,dir*.695)
            for(let j=-5;j<=5;j++)face(dir*j*.27,y+.4+j*.226,.67,.29,.065,.69,steel)
          }
        }else if(!brick && !left){
          face(0,y-.82,.61,6.25,.2,1.22,trim)
          for(const v of [-.53,-.33,-.13])face(0,y+v,1.16,6.21,.05,.07,steel)
          face(0,y+.09,1.16,6.27,.08,.1,steel)
          for(let j=-3;j<=3;j++)face(j,y-.34,1.16,.06,.84,.11,steel)
        }
      }
      if(near){
        for(const k of [-1,1]){
          face(k*3.23,(h+3)/2,.14,.26,h-3,.34,brick?concrete:accent)
          face(k*3.23,h-.4,.19,.46,.52,.48,edge)
        }
        if(left){
          for(const y of [4.2,7.4])face(-2.95,y,.46,.15,.12,.95,steel)
          face(-2.95,5.8,.95,4.55,.89,.28,steel,cube,Math.PI/2)
          face(-2.95,5.8,1.11,4.41,.74,.065,0xffffff,boards[id%5],Math.PI/2)
        }
      }
    }
  }
  return {block,boards,pane}
}
