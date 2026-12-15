import * as T from './three.mjs'

// Local +Z runs from the emitter to the traced world-space hit.
export function createLasers(scene){
  const tube=new T.CylinderGeometry(9,1,1,32,1,true)
  tube.rotateX(Math.PI/2).translate(0,0,.5)
  const ring=new T.TorusGeometry(1,.08,8,48)
  const sphere=new T.SphereGeometry(1,24,16)
  const hot=new T.MeshBasicMaterial({color:0xfffbee,fog:false})
  const core=new T.MeshBasicMaterial({color:0xfffdfa,fog:false,transparent:true,depthWrite:false})
  function glow(color,opacity){
    return new T.MeshBasicMaterial({color,opacity,transparent:true,depthWrite:false,fog:false})
  }
  const root=new T.Group()
  root.visible=false
  scene.add(root)
  const direction=new T.Vector3()
  function emitter(color,side){
    const group=new T.Group()
    root.add(group)
    const layers=[core,glow(color,.92),glow(color,.32),glow(color,.12)]
    const sizes=[.45,1,1.55,2.3]
    const shells=layers.map((material,i)=>{
      const mesh=new T.Mesh(tube,material)
      mesh.renderOrder=i===0 ? 5 : i
      group.add(mesh)
      return mesh
    })
    const pulses=[0,1,2].map(()=>{
      const mesh=new T.Mesh(ring,glow(color,.88))
      mesh.renderOrder=4
      group.add(mesh)
      return mesh
    })
    return (camera,end,time,active)=>{
      group.visible=active
      if(!active)return
      // Place the origins just outside the frustum in portrait and landscape.
      const halfHeight=.44*Math.tan(T.MathUtils.degToRad(camera.fov/2))
      const halfWidth=halfHeight*camera.aspect
      group.position.set(side*halfWidth*1.12,halfHeight*(side?-.35:-1.26),-.44)
        .applyMatrix4(camera.matrixWorld)
      const length=direction.subVectors(end,group.position).length()
      group.lookAt(end)
      const radius=Math.min(halfWidth,halfHeight)*(side ? .039 : .16)*(1+.05*Math.sin(time*36))
      shells.forEach((mesh,i)=>mesh.scale.set(radius*sizes[i],radius*sizes[i],length))
      pulses.forEach((mesh,i)=>{
        const phase=(time*(side?1.1:1.9)+i/3)%1
        // Spread the pulses along the visible beam despite perspective foreshortening.
        const t=phase/(1+(length/.44-1)*(1-phase))
        mesh.position.z=t*length
        mesh.scale.setScalar(radius*(1+8*t)*(1.7+phase*2))
        mesh.material.opacity=.9*(1-phase)
      })
    }
  }
  const left=emitter(0xff1235,-1), right=emitter(0xff1235,1), mouth=emitter(0x00cbff,0)
  const spark=new T.Mesh(sphere,hot)
  const aura=new T.Mesh(sphere,glow(0xff1235,.42))
  const shock=new T.Mesh(ring,glow(0x44eeff,.8))
  const light=new T.PointLight(0xff1235,0,9)
  root.add(spark,aura,shock)
  // Keep light count constant to avoid recompiling town shaders on every shot.
  scene.add(light)
  return function update(camera,end,time,beam,blast,impact,age){
    const wasVisible=root.visible
    root.visible=!!(beam||blast)
    light.intensity=0
    if(!root.visible)return wasVisible
    left(camera,end,time,!blast)
    right(camera,end,time,!blast)
    mouth(camera,end,time,blast)
    spark.visible=aura.visible=impact
    shock.visible=impact && blast
    if(impact){
      const radius=blast ? .85 : .23
      const color=blast?0x00cfff:0xff1833
      spark.position.copy(end)
      spark.scale.setScalar(radius*(1+.12*Math.sin(time*52)))
      aura.position.copy(end)
      aura.scale.setScalar(radius*2)
      aura.material.color.setHex(color)
      light.position.copy(end).addScaledVector(direction.subVectors(camera.position,end).normalize(),.8)
      light.color.setHex(color)
      light.intensity=blast?58:13
      if(blast){
        shock.position.copy(light.position)
        shock.lookAt(camera.position)
        shock.scale.setScalar(.8+age*7.2)
        shock.material.opacity=1-age
      }
    }
    return true
  }
}
