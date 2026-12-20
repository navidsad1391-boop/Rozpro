import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

// Full 3D scene. The locally bundled Cesium Man model is CC BY 4.0.
export async function loadFootballScene() {
  const renderer = new THREE.WebGLRenderer({antialias:true, alpha:false, preserveDrawingBuffer:true, powerPreference:'high-performance'});
  renderer.setPixelRatio(1); renderer.setSize(960,540,false);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  const scene=new THREE.Scene();scene.background=new THREE.Color('#90c5e6');scene.fog=new THREE.Fog('#90c5e6',35,85);
  const camera=new THREE.PerspectiveCamera(46,960/540,.1,100);camera.position.set(0,4.4,11.5);camera.lookAt(0,1.4,-8);
  scene.add(new THREE.HemisphereLight('#eaf8ff','#627652',2.5));const sun=new THREE.DirectionalLight('#ffffff',2.4);sun.position.set(-7,15,10);scene.add(sun);
  const mat=(c)=>new THREE.MeshStandardMaterial({color:c,roughness:.84});
  const box=(x,y,z,w,h,d,m)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);mesh.position.set(x,y,z);scene.add(mesh);return mesh};
  const grass=mat('#388b47'),stripe=mat('#409950'),white=mat('#f3f5ed');
  box(0,-.13,-8,36,.2,56,grass);
  for(let z=-30;z<18;z+=8)box(0,-.015,z,36,.025,4,stripe);
  // Penalty area lines and the goal stand in real 3D space.
  box(0,.01,-4,16,.03,.08,white);box(-8,.01,-8, .08,.03,8,white);box(8,.01,-8,.08,.03,8,white);
  const goalZ=-12.2, goalWidth=7.32, goalHeight=2.44;
  const post=(x,y,z,sx,sy,sz)=>box(x,y,z,sx,sy,sz,white);
  post(-goalWidth/2,goalHeight/2,goalZ,.1,goalHeight,.1);post(goalWidth/2,goalHeight/2,goalZ,.1,goalHeight,.1);post(0,goalHeight,goalZ,goalWidth,.1,.1);
  const netPoints=[];for(let x=-3.65;x<=3.66;x+=.36){netPoints.push(x,0,goalZ-.4,x,goalHeight,goalZ-.4)}for(let y=0;y<=goalHeight;y+=.24){netPoints.push(-3.66,y,goalZ-.4,3.66,y,goalZ-.4)}
  const netGeo=new THREE.BufferGeometry();netGeo.setAttribute('position',new THREE.Float32BufferAttribute(netPoints,3));scene.add(new THREE.LineSegments(netGeo,new THREE.LineBasicMaterial({color:'#e4edf0',transparent:true,opacity:.55})));
  // Stadium walls and colored seats, kept low-poly for phones.
  const stand=mat('#314c65');box(0,1.3,-24,40,2.6,2,stand);box(-18,1.3,-6,2,2.6,38,stand);box(18,1.3,-6,2,2.6,38,stand);
  const seatMats=['#e65d57','#f5d276','#d7ecf2','#5fa8e6'].map(mat);
  for(let i=0;i<70;i++)box(-17+(i%35),2.72+Math.floor(i/35)*.36,-22.9,.65,.25,.12,seatMats[i%4]);
  // A real sphere with dark patches, rather than a flat emoji.
  const ball=new THREE.Group();const ballMesh=new THREE.Mesh(new THREE.SphereGeometry(.24,28,20),new THREE.MeshStandardMaterial({color:'#f7f7f2',roughness:.6}));ball.add(ballMesh);
  const patchMat=mat('#202831');const dirs=[new THREE.Vector3(0,1,0),new THREE.Vector3(0,-1,0)];
  for(let i=0;i<5;i++){let a=i*Math.PI*2/5;dirs.push(new THREE.Vector3(Math.cos(a)*.894,.447,Math.sin(a)*.894));dirs.push(new THREE.Vector3(Math.cos(a+.628)*.894,-.447,Math.sin(a+.628)*.894));}
  for(const dir of dirs){const patch=new THREE.Mesh(new THREE.CircleGeometry(.092,5),patchMat);patch.position.copy(dir.clone().multiplyScalar(.239));patch.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),dir);ball.add(patch)}scene.add(ball);
  const shadow=new THREE.Mesh(new THREE.CircleGeometry(.27,24),new THREE.MeshBasicMaterial({color:'#001200',transparent:true,opacity:.28,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.012;scene.add(shadow);
  let gltf;
  try{gltf=await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}characters/cesium-man.glb`)}catch(e){renderer.dispose();throw e}
  function makePlayer(){const model=clone(gltf.scene);const bounds=new THREE.Box3().setFromObject(model);const size=new THREE.Vector3();bounds.getSize(size);if(!size.y)throw Error('مدل سه‌بعدی معتبر نیست');const scale=1.8/size.y;model.scale.setScalar(scale);model.position.set(-((bounds.min.x+bounds.max.x)/2)*scale,-bounds.min.y*scale,0);const pivot=new THREE.Group();pivot.add(model);scene.add(pivot);return {pivot,model,mixer:new THREE.AnimationMixer(model)};}
  const keeper=makePlayer(),shooter=makePlayer();keeper.pivot.position.set(0,0,-11.6);shooter.pivot.position.set(-.55,0,2.8);shooter.pivot.rotation.y=Math.PI;
  const keeperAction=gltf.animations.length?keeper.mixer.clipAction(gltf.animations[0]).play():null;
  const shooterAction=gltf.animations.length?shooter.mixer.clipAction(gltf.animations[0]).play():null;
  const kickingLeg=shooter.model.getObjectByName('leg_joint_R_1');
  let lastTime=performance.now(), lastKeeperX=0;
  return {
    draw(ctx,w,h,game){
      const now=performance.now(),dt=Math.min((now-lastTime)/1000,.1);lastTime=now;
      const x=(game.goalkeeperX-.5)*7.2;const speed=Math.abs(x-lastKeeperX)/Math.max(dt,.016);lastKeeperX=x;
      keeper.pivot.position.x=x;keeper.pivot.rotation.z=-game.dive*.8;
      if(keeperAction){keeperAction.paused=speed<.12&&!game.dive;keeper.mixer.update(dt)}
      const shot=game.objects[0];if(shooterAction){shooterAction.paused=false;shooter.mixer.setTime(shot?Math.min(shot.t,.5)*.7:0);if(kickingLeg&&shot&&shot.t<.5)kickingLeg.rotation.x+=Math.sin(shot.t/.5*Math.PI)*.85;}
      if(shot){const t=Math.min(1,shot.t);const direction=(shot.tx-.5)*7.2;ball.position.set(direction*t,.24+Math.sin(Math.PI*t)*.42,2.4-14*t);ball.rotation.x-=dt*17;ball.rotation.z+=dt*5;shadow.position.x=ball.position.x;shadow.position.z=ball.position.z;shadow.material.opacity=.3-(ball.position.y-.24)*.2;}
      else{ball.position.set(.12,.24,2.4);shadow.position.set(.12,.012,2.4)}
      renderer.render(scene,camera);ctx.drawImage(renderer.domElement,0,0,w,h);
    },
    dispose(){keeper.mixer.stopAllAction();shooter.mixer.stopAllAction();const geometries=new Set(),materials=new Set();scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m));});geometries.forEach(g=>g.dispose());materials.forEach(m=>{m.map?.dispose();m.dispose()});renderer.dispose();renderer.forceContextLoss();}
  };
}
