// Compare 3D direction with projected finger length. A finger pointing at
// the camera is foreshortened and often hides the thumb or its own joints.
export function sevenPose(points,world,label,width,height,confidence=1){
  const p=world?.length===21 ? world : points.map(({x,y,z})=>({x:x*width,y:y*height,z:z*width}))
  const d=(a,b)=>Math.hypot(p[a].x-p[b].x,p[a].y-p[b].y,p[a].z-p[b].z)
  const screen=(a,b)=>Math.hypot((points[a].x-points[b].x)*width,(points[a].y-points[b].y)*height)
  const length=d(5,8),palm=d(0,9)
  const straight=i=>d(i,i+3)/(d(i,i+1)+d(i+1,i+2)+d(i+2,i+3))
  const folded=[9,13,17].filter(i=>straight(i)<.86 || d(0,i+3)<1.17*d(0,i)).length
  const index=straight(5)
  const thumb=d(4,5)>.42*palm && d(4,9)>.62*palm && straight(1)>.68
  const up=(p[5].y-p[8].y)/length
  const depth=(p[5].z-p[8].z)/length
  const span=Math.max(1,screen(0,9),screen(5,17)*.85)
  const lift=(points[5].y-points[8].y)*height/span
  const reach=screen(5,8)/span
  const seven=folded>=2 && thumb && index>.76 && length>.47*palm
  const pointing=folded>=1 && index>.61 && length>.33*palm
  return {
    label,confidence,x:points[0].x,y:points[0].y,span:span/Math.max(width,height),
    up:seven && up>.57 && lift>.31 && Math.abs(depth)<.79,
    forward:pointing && depth>.51 && Math.abs(up)<.72 && lift<.68,
    pointing,depth,lift,reach,tip:{x:points[8].x,y:points[8].y}
  }
}

export class SevenMotion {
  constructor(){this.reset()}
  reset(){
    this.track=null
    this.ready=false
    this.turn=null
    this.reference=null
    this.upCount=0
  }
  update(hands,now,sensitivity=50){
    const tune=(sensitivity-50)/50
    const hold=65-25*tune
    if(this.track && (now-this.last>320 || now-this.lastUp>2200))this.reset()
    let hand
    if(this.track){
      let nearest=Infinity
      for(const h of hands){
        const dist=Math.hypot(h.x-this.track.x,h.y-this.track.y)
        // A low-confidence left/right flip is common during rotation. Only
        // tolerate it for a single hand that stayed close to the same wrist.
        const mismatch=h.label!==this.label
        if(mismatch && !(hands.length===1 && h.confidence<.75 && dist<.1))continue
        if(dist>Math.max(.21,this.track.span*1.9) || dist>=nearest)continue
        nearest=dist
        hand=h
      }
    }else{
      hand=hands.find(h=>h.up)
      if(hand){
        this.start=now
        this.label=hand.label
        this.reference=hand
      }
    }
    if(this.turn!=null && now-this.turn>180)this.turn=null
    if(!hand)return {phase:this.ready?'ready':'idle',shot:false}

    this.last=now
    this.track=hand
    const ref=this.reference
    const drop=ref.lift-hand.lift
    const shorter=hand.reach<ref.reach*(.76+.08*tune)
    const towards=hand.depth-ref.depth>.18-.06*tune
    const turned=hand.pointing && hand.depth>.29-.09*tune && drop>.22-.08*tune &&
      (hand.forward || (shorter && (towards || hand.depth>.42)))
    // At phone frame rates the confirmation interval can end partway
    // through a turn. Count two actual upward observations, never just time.
    if(this.upCount>=2 && now-this.start>=hold)this.ready=true
    if(this.ready && turned){
      this.turn??=now
      if(now-this.turn>=30-10*tune){
        this.reset()
        return {phase:'fired',shot:true,tip:hand.tip}
      }
    }else if(hand.up){
      this.upCount++
      this.lastUp=now
      if(hand.lift>ref.lift)this.reference=hand
      if(this.upCount>=2 && now-this.start>=hold)this.ready=true
      this.turn=null
    }else if(!this.ready && now-this.lastUp>130){
      this.reset()
      return {phase:'idle',shot:false}
    }
    return {phase:this.ready?'ready':'raising',shot:false,tip:hand.tip}
  }
}
