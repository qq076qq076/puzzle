import {mobile} from './mobile.js'
import {treeModel,carBody} from './detail.js'
import {lampModel} from './surfaces.js'
import {destructibles} from './destruction.js'
import * as T from './three.mjs'

export function town(scene) {
  scene.background=new T.Color(0x65cafa)
  scene.fog=new T.FogExp2(0xd5e0e5,.012)
  const sun=new T.DirectionalLight(0xffefda,2.45)
  sun.position.set(36,62,27)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-58,right:58,top:58,bottom:-58,near:.5,far:170})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias=.042
  sun.shadow.bias=-.00015
  scene.add(new T.HemisphereLight(0xe7f2ff,0xe4c9b2,mobile?1.55:1.12),sun)
  const sky=new T.Mesh(new T.SphereGeometry(230,48,24),new T.ShaderMaterial({
    side:T.BackSide,
    vertexShader:'varying float y; void main(){y=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying float y;void main(){gl_FragColor=vec4(mix(vec3(.96,.97,.87),vec3(.31,.56,.80),smoothstep(-20.,116.,y)),1.);}'
  }))
  sky.name='fallback-sky'
  scene.add(sky)
  let seed=92
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  const cube=new T.BoxGeometry(), ball=new T.DodecahedronGeometry(1,mobile?0:1), cone=new T.ConeGeometry(1,1,8)
  const glass=new T.BoxGeometry(), roofTile=new T.BoxGeometry(), stone=new T.BoxGeometry(), street=new T.BoxGeometry()
  glass.name='glass'
  roofTile.name='roof'
  stone.name='stone'
  street.name='street'
  const [branches,leaves]=treeModel(mobile?14:42)
  const [,farLeaves]=treeModel(mobile?4:10)
  const lamp=lampModel()
  const paving=new T.BoxGeometry(),plaster=new T.BoxGeometry()
  paving.name='paving'
  plaster.name='plaster'
  const sedan=carBody([[-2,.79,.63,1.12],[-1.76,.94,.51,1.26],[-1,.96,.5,1.27],[1,.96,.5,1.19],[1.85,.9,.55,1.12],[2.05,.78,.67,1]],'paint')
  const cabin=carBody([[-1.62,.77,1.19,1.25],[-.96,.74,1.17,1.68],[-.55,.75,1.17,1.78],[.36,.76,1.15,1.73],[1.23,.83,1.1,1.17]],'glass')
  const canopy=carBody([[-1,.69,1.63,1.69],[-.6,.72,1.72,1.8],[.35,.72,1.66,1.75],[.49,.69,1.62,1.68]],'paint')
  const tire=new T.CylinderGeometry(1,1,1,16).rotateZ(Math.PI/2)
  const dial=new T.CylinderGeometry(1,1,1,48).rotateX(Math.PI/2)
  const batches=new Map(), item=new T.Object3D(), anchor=new T.Object3D()
  const objects=[]
  let owner
  function begin(duration=.35){
    owner={parts:[],box:new T.Box3(),duration}
    objects.push(owner)
  }
  function origin(x=0,z=0,a=0){
    anchor.position.set(x,0,z)
    anchor.rotation.y=a
    anchor.updateMatrix()
  }
  function add(x,y,z,w,h,d,color,shape=cube,tilt=0,structure=false){
    if(shape===cube && structure)shape=stone
    if(shape===cube && color===dark && h>1 && Math.max(w,d)>1)shape=glass
    item.position.set(x,y,z)
    item.rotation.z=tilt
    item.scale.set(w,h,d)
    item.updateMatrix()
    if(!batches.has(shape)) batches.set(shape,[])
    batches.get(shape).push([item.matrix.clone().premultiply(anchor.matrix),new T.Color(color),owner,structure,owner?.assembly])
  }
  const white=0xf1e8d6, dark=0x223648, red=0xae4331
  add(0,-.4,0,220,.6,220,0x789565)
  add(0,0,0,27,.2,27,0xffffff,paving)
  // The central square stays visible when the player looks down.
  for(let i=-4;i<=4;i++){
    add(i*2,.11,0,.05,.02,19,0xd6b789)
    add(0,.11,i*2,19,.02,.05,0xd6b789)
  }
  const basin=new T.CylinderGeometry(1,1,1,24)
  begin(.38)
  add(0,.42,0,3.4,.72,3.4,white,basin)
  add(0,.81,0,3,.1,3,0x24c7f6,basin)
  add(0,1.45,0,.36,1.5,.36,white,basin)
  add(0,2.3,0,1.5,.32,1.5,white,basin)
  add(0,2.5,0,1.3,.1,1.3,0x24c7f6,basin)
  add(0,3,0,.24,1,.24,white,basin)
  add(0,3.85,0,.55,.55,.55,0xffb515,ball)
  owner=null
  for(let i=0;i<36;i++){
    const a=i*Math.PI/18
    origin(-Math.sin(a)*90,-Math.cos(a)*90,a)
    add(0,0,0,20,16+random()*24,22,i%2?0x409e94:0x3286a2,cone)
    add(0,0,8,14,20+random()*18,14,0x559f83,cone)
  }
  for(let side=0;side<4;side++){
    const a=-side*Math.PI/2
    origin(0,0,a)
    for(const x of [-5,5]){
      begin(.15)
      for(const k of [-1,1])add(x+k,.46,-6,.18,.7,.55,dark)
      add(x,.85,-6,2.7,.18,.8,0xb55530)
      add(x,1.35,-6.35,2.7,.66,.16,0xb55530)
    }
    begin(.12)
    add(7,.52,-7,2.5,.84,2.5,white)
    add(7,1,-7,2.3,.5,2.3,0x30af64)
    for(let j=0;j<9;j++)add(6.25+j%3*.75,1.38,-7.75+Math.floor(j/3)*.75,.33,.3,.33,j%2?0xff4e56:0xffce20,ball)
    owner=null
    add(0,.15,-38,9,.2,57,side===2?0x4091a1:0xe2e3e6,side===2?glass:street)
    for(let n=0;n<13;n++){
      const z=-12-n*4
      owner=null
      if(side!==2)add(0,.27,z,.24,.04,1.8,white)
      if(n===0 && side!==2)for(let i=-4;i<=4;i++)add(i,.28,z,.52,.05,2,white)
      for(const sign of [-1,1]){
        const x=sign*5.4
        owner=null
        add(x,.15,z,1.8,.5,4,white,paving)
        begin(.14)
        if(n===0){
          add(x,.4,z,1.42,1.42,1.42,0xffffff,lamp)
        }else if(n%3===0){
          add(x,2.6,z,.15,4.6,.15,dark)
          add(x,4.85,z,.68,.2,.68,dark)
          add(x,5.3,z,.5,.8,.5,0xfff29a)
          add(x,5.86,z,.65,.45,.65,dark,cone)
        }else{
          const height=.91+random()*.27
          add(x,.4,z,.92,height,.92,0xffffff,branches)
          add(x,.4,z,.92,height,.92,n%2?0xffffff:0xd8f1b8,n>3?farLeaves:leaves)
        }
        if(n%4===1 && side!==2){
          begin(.2)
          const car=sign*2.5,paint=[red,0x02badd,0xffad12,white][(n+side+(sign+1)/2)%4]
          owner.car=true
          add(car,0,z,1,1,1,paint,sedan)
          add(car,0,z,1,1,1,0x1b2d37,cabin)
          add(car,0,z,1,1,1,paint,canopy)
          add(car,.83,z+2.05,.94,.21,.05,0x181a1d)
          add(car,.78,z+2.09,.46,.14,.04,white)
          for(const k of [-1,1]){
            add(car+k*.62,.97,z+2.022,.34,.12,.07,white)
            add(car+k*.63,1,z-2.01,.31,.15,.06,red)
            add(car+k*.757,1.43,z-.23,.06,.56,.1,0x17191c)
            add(car+k*.97,1.31,z+.81,.24,.11,.18,paint)
            for(const j of [-1,1])add(car+k*.965,1.06,z+j*.54,.035,.04,.22,0xd7dbd9)
            for(const j of [-1,1]){
              add(car+k*.9,.62,z+j*1.31,.22,.36,.36,0x17191a,tire)
              add(car+k*1.02,.62,z+j*1.31,.04,.21,.21,0xb5b8b5,tire)
            }
          }
        }
      }
      if(side===2 && n%3===1){
        begin()
        add(0,.6,z,3,.8,4,0x844533)
        add(0,2.7,z,.12,4,.12,dark)
        add(.9,3,z,1.8,2.8,.12,white)
      }
    }
    for(let row=0;row<5;row++) for(let col=0;col<5;col++){
      const x=12+row*10,z=-12-col*10
      const distant=mobile && x*x+z*z>1156
      const tower=row+col>=3 && random()<.42
      const h=tower?15+Math.floor(random()*6)*2.5:6+Math.floor(random()*3)*2.5
      const wall=[0xcf9776,0xe5dbcf,0xcc816b,0x95aa9f,0xd9bd91][Math.floor(random()*5)]
      const roof=[red,0x425362,0xbd6543][Math.floor(random()*3)]
      owner=null
      add(x,0,z,9.6,.5,9.6,white,paving)
      begin(tower ? .55 : .32)
      const brick=!tower && (side+row+col)%3===0
      add(x,h/2,z,7,h,7,tower?0xafc2cf:brick?0xfff4e3:wall,brick?stone:plaster,0,true)
      add(x,h,z,7.7,.45,7.7,white)
      if(tower){
        add(x,h+1,z,4,2,4,0x42778e)
        add(x,h+3,z,.16,3,.16,dark)
        add(x,h+4.5,z,.22,.22,.22,red,ball)
      }else{
        for(const sign of [-1,1])add(x+sign*1.94,h+1,z,4.45,.42,7.9,roof===red?0xffeedd:roof===0x425362?0x6e95ae:0xffd4ab,roofTile,-sign*.44)
        add(x,h+1,z,.36,2,7.95,roof)
        add(x+2,h+1.5,z-2,.9,2.8,.9,wall)
        add(x+2,h+3,z-2,1.15,.28,1.15,red)
        for(let j=0;j<4;j++)add(x,h+.25+j*.4,z,6.9-1.7*j,.45,7,wall)
      }
      for(let floor=4.5;floor<h;floor+=2.5){
        if(tower){
          const glassTint=[0x214669,0x2d6d8b,0x396381,0x285581][(row+col+side)%4]
          add(x,floor,z,7.15,1.42,7.15,glassTint,glass)
          if(!distant)for(const k of [-2.4,-.8,.8,2.4]){
            add(x+k,floor,z+3.59,.11,1.5,.1,0xa3c6d8)
            add(x-3.59,floor,z+k,.1,1.5,.11,0xa3c6d8)
          }
          add(x,floor-.8,z,7.32,.17,7.32,white)
          continue
        }
        for(const k of [-2,0,2]){
          const pane=random()<.10?0xf9c882:dark
          add(x+k,floor,z+3.51,1.1,1.4,.1,pane)
          add(x-3.51,floor,z+k,.1,1.4,1.1,pane)
          if(distant)continue
          for(const side of [-1,1]){
            add(x+k+side*.6,floor,z+3.57,.1,1.55,.13,white)
            add(x-3.57,floor,z+k+side*.6,.13,1.55,.1,white)
          }
          add(x+k,floor,z+3.59,.055,1.4,.08,white)
          add(x-3.59,floor,z+k,.08,1.4,.055,white)
          add(x+k,floor+.18,z+3.58,1.2,.08,.12,white)
          add(x-3.58,floor+.18,z+k,.12,.08,1.2,white)
          add(x+k,floor-.75,z+3.6,1.4,.15,.32,white)
          add(x-3.6,floor-.75,z+k,.32,.15,1.4,white)
        }
        if(!distant && floor===4.5){
          add(x,floor-.7,z+3.88,5,.2,.9,white)
          add(x,floor-.4,z+4.28,5,.55,.16,roof)
          for(let j=-2;j<=2;j++)add(x+j,floor,z+4.05,.55,.32,.36,0x36ab64,ball)
        }
      }
      add(x,1.55,z+3.51,5.9,2.6,.15,dark)
      add(x-3.51,1.55,z,.15,2.6,5.9,dark)
      if(distant){
        // One canopy per side keeps the same collision envelope as the stripes.
        add(x,3,z+4,7,.38,1.35,roof)
        add(x-4,3,z,1.35,.38,7,roof)
        continue
      }
      for(let i=-3;i<=3;i++){
        const shade=i%2?roof:white
        add(x+i,3,z+4,1,.38,1.35,shade)
        add(x-4,3,z+i,1.35,.38,1,shade)
      }
      for(const sign of [-1,1]){
        add(x+sign*1.2,1.6,z+3.62,.2,2.7,.12,white)
        add(x-3.62,1.6,z+sign*1.2,.12,2.7,.2,white)
      }
    }
    begin(.65)
    // Station clock, windmill, lighthouse and lantern gate.
    if(side===0){
      add(0,5,-39,16,10,7,0xffffff,stone,0,true)
      for(const sign of [-1,1])add(sign*5.7,10,-39,5.4,.6,7.5,red,roofTile)
      add(0,6.5,-35,16,.45,2,red,roofTile)
      for(let j=-3;j<=3;j++){
        add(j*2.25,8.25,-35.45,1.25,2,.2,dark)
        add(j*2.25,3,-34.4,.42,6.4,.42,white)
      }
      add(0,14,-38,6,8,6,white,plaster,0,true)
      owner.assembly="spire"
      const turret=new T.ConeGeometry(5,7,4).rotateY(Math.PI/4)
      turret.name='roof'
      add(0,21,-38,1,1,1,0xfff3df,turret)
      add(0,24.52,-38,.28,.28,.28,0xbf9953,ball)
      owner.assembly=null
      add(0,2.9,-34.94,3.9,5.8,.2,dark)
      add(0,2.9,-34.82,.2,5.8,.2,white)
      add(0,5.1,-34.82,4,.24,.2,white)
      add(0,18,-38,7,.6,7,red)
      owner.assembly="spire"
      add(0,24.8,-38,.14,2,.14,dark)
      add(1.3,25.3,-38,2.6,1.2,.15,red)
      owner.assembly="clock"
      add(0,14.5,-34.9,2.35,2.35,.32,dark,dial)
      add(0,14.5,-34.65,2.12,2.12,.22,white,dial)
      for(let tick=0;tick<12;tick++){
        const t=tick*Math.PI/6
        add(-1.83*Math.sin(t),14.5+1.83*Math.cos(t),-34.51,.11,.34,.08,dark,cube,t)
      }
      add(0,15,-34.39,.23,1.35,.1,dark)
      add(.5,14.25,-34.39,1.35,.23,.1,dark,cube,-.45)
      owner.assembly=null
      for(const sign of [-1,1]){
        for(let i=2;i<=3;i++){
          const x=sign*i*2.25
          add(x,8.26,-35.27,.085,2.2,.09,0xe4dbc7)
          add(x,8.4,-35.24,1.24,.075,.08,0xe4dbc7)
        }
        for(const y of [6.24,9.85,10.25])add(sign*5.5,y,-35.44,5.5,.18,.45,white)
      }
      for(const y of [10.6,11.2,17.45])add(0,y,-38,6.4,.2,6.4,white)
      for(const x of [-2.76,2.76])add(x,14.3,-34.95,.31,6.25,.29,0xc6a785)
      for(let i=-2;i<=2;i++)add(i*3.25,3,-35.4,2.6,6,.3,dark)
    } else if(side===1){
      add(0,8,-35,6,16,6,white,cube,0,true)
      for(const h of [3,7,11])add(0,h,-31.94,1.6,2,.2,dark)
      owner.assembly="spire"
      add(0,18,-35,5,6,5,red,cone)
      owner.assembly=null
      for(let j=0;j<4;j++){
        const t=.5+j*Math.PI/2
        add(-4*Math.sin(t),14+4*Math.cos(t),-31,1.6,8,.4,0xffb120,cube,t)
      }
      add(0,14,-31.6,1,1,1.35,red,ball)
      add(0,14,-30.6,1,1,1,red,ball)
    } else if(side===2){
      for(let i=0;i<6;i++)add(0,i*3+1.5,-38,5,3,5,i%2?red:white,cube,0,true)
      owner.assembly="spire"
      add(0,19,-38,6,2,6,dark)
      add(0,21,-38,3,2,3,0xffef66)
      add(0,24,-38,4,4,4,red,cone)
    } else {
      for(const x of [-6,6])add(x,7,-29,1,14,1,red)
      add(0,14,-29,17,1,3,dark)
      add(0,12,-29,14,.7,1,red)
      for(let i=-2;i<=2;i++){
        add(i*2,11.6,-29,.1,.8,.1,dark)
        add(i*2,10.6,-29,.8,1.15,.8,red,ball)
      }
      for(const s of [-1,1])for(let j=0;j<4;j++){
        begin(.2)
        const x=s*3.7,z=-14-j*4
        add(x,1,z,2.1,1.6,3,0xaa5544)
        for(const k of [-1,1])add(x,2.55,z+k*1.4,.15,2,.15,dark)
        add(x,3.6,z,2.4,.35,3.6,j%2?0xf74779:0xfdb412)
        for(let i=-1;i<=1;i++)add(x,2,z+i,.48,.45,.45,j%2?0x84de37:red,ball)
      }
    }
  }
  return destructibles(scene,batches,objects)
}
