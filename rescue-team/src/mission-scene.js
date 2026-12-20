import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// This is a camera overlay, not world-anchored AR. No camera frame leaves the device.
export function createMissionScene(container, markers) {
  const renderer = new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
  renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.domElement.className='scene-canvas';container.appendChild(renderer.domElement);
  const scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera(-4,4,3,-3,.1,60);camera.position.set(0,1,16);camera.lookAt(0,0,0);
  scene.add(new THREE.HemisphereLight(0xe6f5ff,0x44516a,2.5));
  const light=new THREE.DirectionalLight(0xffffff,3);light.position.set(2,6,8);scene.add(light);
  const cache=new Map(), markerGroups=[], mix=[];let stopped=false,frame=0,fx=null;
  const mat=(color,extra={})=>new THREE.MeshStandardMaterial({color,roughness:.58,metalness:.08,...extra});
  const box=(w,h,d,color)=>new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(color));
  const sphere=(r,color)=>new THREE.Mesh(new THREE.SphereGeometry(r,18,12),mat(color));
  const base=()=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(.8,.85,.06,28),mat('#2e91c0',{transparent:true,opacity:.62,emissive:'#1d6e9a',emissiveIntensity:.4}));p.position.y=-.76;return p};
  const modelNames={house:'house',tree:'tree',rock:'rock',vehicle:'truck'};
  const loader=new GLTFLoader();
  function load(name){if(!cache.has(name))cache.set(name,loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`));return cache.get(name)}
  function fitModel(gltf){const object=gltf.scene.clone(true),b=new THREE.Box3().setFromObject(object),v=new THREE.Vector3();b.getSize(v);const size=Math.max(v.x,v.y,v.z)||1;object.scale.setScalar(1.6/size);const center=new THREE.Vector3();b.getCenter(center);object.position.set(-center.x*1.6/size,-b.min.y*1.6/size-.69,-center.z*1.6/size);return object}
  function iconModel(icon){
    const g=new THREE.Group();
    if(icon==='fire'){
      for(let i=0;i<5;i++){const flame=new THREE.Mesh(new THREE.ConeGeometry(.18+i*.012,.8+i*.08,7),mat(i%2?'#ffb331':'#f04421',{emissive:'#ff2d00',emissiveIntensity:.5}));flame.position.set((i-2)*.17,-.22+(i%2)*.08,0);flame.rotation.z=(i-2)*-.13;g.add(flame)}
    } else if(icon==='person'){
      let head=sphere(.2,'#e4b48c');head.position.y=.42;g.add(head);let body=box(.34,.53,.2,'#f3bd4d');body.position.y=.03;g.add(body);for(const x of [-.12,.12]){const leg=box(.1,.43,.11,'#293c64');leg.position.set(x,-.45,0);g.add(leg)}
    } else if(icon==='water'){
      const drop=new THREE.Mesh(new THREE.SphereGeometry(.42,20,14),mat('#40b8fa',{transparent:true,opacity:.8,metalness:.2}));drop.scale.y=1.4;drop.position.y=.0;g.add(drop);
    } else if(icon==='animal'){
      const body=sphere(.35,'#ba9a76');body.scale.set(1.25,.75,.8);body.position.y=-.15;g.add(body);const head=sphere(.25,'#d6bd98');head.position.set(.35,.12,0);g.add(head);for(const x of [.25,.45]){const ear=new THREE.Mesh(new THREE.ConeGeometry(.09,.22,4),mat('#a58265'));ear.position.set(x,.4,0);g.add(ear)}
    } else {
      const placeholder=box(.9,1,.8,icon==='house'?'#e0aa74':'#7da3a8');placeholder.position.y=-.15;g.add(placeholder);
    }
    return g;
  }
  for(const marker of markers){const group=new THREE.Group();group.userData.marker=marker;group.add(base());const content=iconModel(marker.icon);group.add(content);group.userData.content=content;scene.add(group);markerGroups.push(group);
    const name=modelNames[marker.icon];if(name)load(name).then(asset=>{if(stopped)return;group.remove(content);const replacement=fitModel(asset);group.add(replacement);group.userData.content=replacement}).catch(e=>console.warn('Could not load mission model:',e));
  }
  function layout(){const rect=container.getBoundingClientRect();if(!rect.width||!rect.height)return;renderer.setSize(rect.width,rect.height,false);const ratio=rect.width/rect.height;camera.left=-3*ratio;camera.right=3*ratio;camera.top=3;camera.bottom=-3;camera.updateProjectionMatrix();for(const g of markerGroups){g.position.x=(g.userData.marker.x-.5)*6*ratio;g.position.y=(.5-g.userData.marker.y)*6;}}
  const observer=new ResizeObserver(layout);observer.observe(container);layout();
  const clock=new THREE.Clock();
  function animate(){if(stopped)return;frame=requestAnimationFrame(animate);const t=clock.getElapsedTime();for(const g of markerGroups){g.userData.content.rotation.y=Math.sin(t*.7)*.20;if(g.userData.marker.icon==='fire')g.userData.content.scale.y=1+Math.sin(t*8)*.12}if(fx){const age=t-fx.started;fx.group.position.y=Math.sin(age*5)*.08;fx.group.rotation.y=age*1.2;if(age>2.4){scene.remove(fx.group);disposeTree(fx.group);fx=null}}renderer.render(scene,camera)}
  frame=requestAnimationFrame(animate);
  function playTool(tool){if(fx){scene.remove(fx.group);disposeTree(fx.group)}const g=new THREE.Group();g.position.set(0,-.2,4);
    if(/آب|غواصی/.test(tool)){for(let i=0;i<18;i++){const drop=sphere(.05+(i%3)*.018,'#3fc9ff');drop.position.set(Math.sin(i*2)*.35,(i%6)*.17-.45,Math.cos(i*2)*.35);g.add(drop)}}
    else if(/تور/.test(tool)){const geo=new THREE.TorusGeometry(.65,.025,8,40);const ring=new THREE.Mesh(geo,mat('#d9e8ef'));g.add(ring);for(let i=-2;i<=2;i++){const line=box(.018,1.05,.018,'#b9d7ed');line.position.x=i*.2;g.add(line);const h=line.clone();h.rotation.z=Math.PI/2;h.position.set(0,i*.2,0);g.add(h)}}
    else if(/قلاب/.test(tool)){const line=new THREE.Mesh(new THREE.CylinderGeometry(.025,.025,1,8),mat('#ced9e2',{metalness:.8}));line.position.y=.4;g.add(line);const hook=new THREE.Mesh(new THREE.TorusGeometry(.28,.055,8,24,Math.PI*1.55),mat('#dbe8ef',{metalness:.8}));hook.position.y=-.15;hook.rotation.z=.3;g.add(hook)}
    else if(/نردبان/.test(tool)){for(let x of [-.32,.32]){const rail=box(.08,1.55,.08,'#e4e9ec');rail.position.x=x;g.add(rail)}for(let y=-.65;y<=.65;y+=.25){const rung=box(.66,.06,.06,'#e4e9ec');rung.position.y=y;g.add(rung)}}
    else if(/آژیر/.test(tool)){const pedestal=new THREE.Mesh(new THREE.CylinderGeometry(.36,.4,.18,20),mat('#27384b'));pedestal.position.y=-.4;g.add(pedestal);const lamp=sphere(.34,'#ef3943');lamp.scale.y=.75;lamp.position.y=-.05;g.add(lamp);const beacon=new THREE.PointLight('#ff2336',10,5);beacon.position.z=1;g.add(beacon)}
    else {const shield=new THREE.Mesh(new THREE.IcosahedronGeometry(.55,1),mat('#31a7ee',{metalness:.4}));g.add(shield)}
    scene.add(g);fx={group:g,started:clock.getElapsedTime()};}
  function disposeTree(root){root.traverse(o=>{o.geometry?.dispose();const materials=Array.isArray(o.material)?o.material:[o.material];for(const m of materials){m?.map?.dispose();m?.dispose()}})}
  return {playTool,dispose(){if(stopped)return;stopped=true;cancelAnimationFrame(frame);observer.disconnect();disposeTree(scene);renderer.dispose();renderer.domElement.remove()}};
}
