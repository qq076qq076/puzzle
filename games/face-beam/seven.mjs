// MediaPipe world landmarks use metres. When unavailable, approximate the
// same axes with pixel coordinates (normalized Z uses the image width).
export function sevenPose(points,world,label,width,height){
  const p=world?.length===21 ? world : points.map(({x,y,z})=>({x:x*width,y:y*height,z:z*width}))
  const d=(a,b)=>Math.hypot(p[a].x-p[b].x,p[a].y-p[b].y,p[a].z-p[b].z)
  const length=d(5,8), palm=d(0,9)
  const straight=i=>d(i,i+3)/(d(i,i+1)+d(i+1,i+2)+d(i+2,i+3))
  const folded=[9,13,17].filter(i=>straight(i)<.84 || d(0,i+3)<1.12*d(0,i)).length
  const index=straight(5)>.84 && length>.58*palm
  const thumb=d(4,5)>.51*palm && d(4,9)>.73*palm && straight(1)>.78
  const seven=folded>=2 && index && thumb
  const up=(p[5].y-p[8].y)/length
  const forward=(p[5].z-p[8].z)/length
  const screenLift=(points[5].y-points[8].y)*height
  const span=Math.hypot((points[0].x-points[9].x)*width,(points[0].y-points[9].y)*height)
  return {
    label,x:points[0].x,y:points[0].y,span:span/Math.max(width,height),
    up:seven && up>.70 && screenLift>span*.42 && Math.abs(forward)<.65,
    forward:seven && forward>.65 && Math.abs(up)<.63 && screenLift<span*.65,
    tip:{x:points[8].x,y:points[8].y}
  }
}

export class SevenMotion {
  constructor(){this.reset()}
  reset(){
    this.track=null
    this.ready=false
    this.turn=null
  }
  update(hands,now){
    if(this.track && (now-this.last>200 || now-this.lastUp>1500))this.reset()
    let hand
    if(this.track){
      let nearest=Infinity
      for(const h of hands){
        if(h.label!==this.track.label)continue
        const dist=Math.hypot(h.x-this.track.x,h.y-this.track.y)
        if(dist>Math.max(.16,this.track.span*1.6) || dist>=nearest)continue
        nearest=dist
        hand=h
      }
    }else{
      hand=hands.find(h=>h.up)
      if(hand)this.start=now
    }
    if(!hand){
      this.turn=null
      return {phase:this.ready?'ready':'idle',shot:false}
    }
    this.last=now
    this.track=hand
    if(hand.up){
      this.lastUp=now
      if(now-this.start>=120)this.ready=true
      this.turn=null
    }else if(!this.ready){
      this.reset()
      return {phase:'idle',shot:false}
    }else if(hand.forward){
      this.turn??=now
      if(now-this.turn>=45){
        this.reset()
        return {phase:'fired',shot:true,tip:hand.tip}
      }
    }else this.turn=null
    return {phase:this.ready?'ready':'raising',shot:false,tip:hand.tip}
  }
}
