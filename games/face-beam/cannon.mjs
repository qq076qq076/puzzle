import * as T from './three.mjs'

// The reticle fixes each impact at launch. Effects share geometry/materials
// and can overlap without applying an impact more than once.
export function createCannon(scene,impact){
  const sphere=new T.SphereGeometry(1,16,12)
  const ring=new T.TorusGeometry(1,.055,6,40)
  const core=new T.MeshBasicMaterial({color:0xfff1a8,fog:false})
  const glow=new T.MeshBasicMaterial({color:0xff660e,transparent:true,opacity:.5,depthWrite:false})
  const pool=[]
  function allocate(){
    const root=new T.Group(),ball=new T.Mesh(sphere,core),halo=new T.Mesh(sphere,glow),wave=new T.Mesh(ring,glow)
    root.add(ball,halo,wave)
    scene.add(root)
    const shot={root,ball,halo,wave,from:new T.Vector3(),end:new T.Vector3()}
    pool.push(shot)
    return shot
  }
  function launch(camera,point,direction,time){
    const s=pool.find(s=>!s.root.visible) || allocate()
    s.from.set(.23,-.28,-.65).applyMatrix4(camera.matrixWorld)
    if(point)s.end.copy(point)
    else s.end.copy(camera.position).addScaledVector(direction,100)
    s.hit=!!point
    s.start=time
    s.duration=T.MathUtils.clamp(s.from.distanceTo(s.end)/90,.13,.65)
    s.root.visible=true
    s.arrived=false
  }
  function update(camera,time){
    let dirty=false
    for(const s of pool){
      if(!s.root.visible)continue
      dirty=true
      const t=(time-s.start)/s.duration
      s.root.position.lerpVectors(s.from,s.end,Math.min(t,1))
      s.wave.visible=t>=1
      if(t<1){
        s.ball.scale.setScalar(.056+.36*t)
        s.halo.scale.setScalar(.11+.65*t)
        continue
      }
      if(!s.arrived){
        s.arrived=true
        if(s.hit)impact(s.end)
      }
      const age=(time-s.start-s.duration)/.38
      if(!s.hit || age>=1){s.root.visible=false;continue}
      s.ball.scale.setScalar(1.35*(1-age))
      s.halo.scale.setScalar(3.4*(1-age))
      s.wave.lookAt(camera.position)
      s.wave.scale.setScalar(.5+8*Math.sqrt(age))
    }
    return dirty
  }
  function reset(){for(const s of pool)s.root.visible=false}
  return {launch,update,reset}
}
