import * as THREE from 'three';
import type {FoodGrain} from '../content/food.ts';
import type {Resources} from './resources.ts';

/** A small diffuse floor keeps vertex-painted morsels legible by reflected
 * firelight when the single point source is under the ironwork. */
export function foodSurface(options:THREE.MeshStandardMaterialParameters){
  const material=new THREE.MeshStandardMaterial(options);
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*vec3(.51,.40,.31);');
  };
  return material;
}

const ramp=THREE.MathUtils.smoothstep;
const ingredients={
  'food-rice':['#fff0c6','#e7c58b'],
  'food-oats':['#e6b968','#ffdca5'],
  'food-beans':['#8e3822','#db8243'],
} as const;

/** One surface, one instanced mesh. Small silhouettes carry the ingredients
 * both in the kettle and at the same scale relative to a serving bowl. */
export function createBroth(r:Resources,serving=false){
  const root=new THREE.Group();root.name=serving?'meal-contents':'simmering-food';
  const liquid=new THREE.Mesh(r.geometry('soup-disc',()=>new THREE.CircleGeometry(.655,10).rotateX(-Math.PI/2)),
    r.own(foodSurface({roughness:.38})));
  liquid.name='broth-surface';liquid.receiveShadow=true;
  const layer=r.own(new THREE.InstancedMesh(r.geometry('floating-food',()=>new THREE.IcosahedronGeometry(1,0)),
    r.own(foodSurface({roughness:.69})),29));
  layer.name='grain-caps-and-bubbles';layer.receiveShadow=true;
  layer.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1.24);
  root.add(liquid,layer);root.visible=false;
  const dummy=new THREE.Object3D(),tone=new THREE.Color(),base=new THREE.Color(),ready=new THREE.Color();
  let count=0,key='';
  function piece(x:number,y:number,z:number,w:number,h:number,d:number,a:number,color:string){
    dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.set(0,a,0);
    dummy.updateMatrix();layer.setMatrixAt(count,dummy.matrix);
    layer.setColorAt(count++,tone.set(color));
  }
  function update(id:string,grain:FoodGrain|null|undefined,progress:number,seconds:number,stir:number,dried=false){
    const salted=id==='salted-rice',fruit=id==='fruit-oats',drink=id==='berry-brew'||id==='berry-culture',stew=id==='bean-stew',porridge=id==='grain-porridge'||fruit||salted;
    const grainId=salted?'food-rice':stew?'food-beans':grain??'food-oats';
    const style=id+grainId;
    if(style!==key){
      key=style;
      base.set(drink?'#dda458':porridge?'#caa969':'#ac7640');
      ready.set(drink?'#9e2742':stew?'#92411d':porridge?(fruit?'#d4925c':grainId==='food-beans'?'#c08043':'#efd39c'):'#d9923d');
    }
    const cook=ramp(progress,.08,.90);
    liquid.material.color.lerpColors(base,ready,cook);
    liquid.material.roughness=porridge?.67:stew?.53:.32;
    root.visible=true;
    const bits=drink?5:stew?17:porridge?20:11;
    const swirl=stir*(porridge?.62:1)+seconds*(porridge?.12:.22);
    const scale=serving?1:ramp(progress,.015,.14);
    count=0;
    for(let i=0;i<bits;i++){
      const a=i*2.4+swirl*(1+.13*Math.sin(i)),rad=.50*Math.sqrt((i+.8)/bits);
      const x=Math.cos(a)*rad,z=Math.sin(a)*rad;
      const y=.011+Math.sin(a*3+seconds*2.4)*(porridge?.007:.014);
      const berry=drink||fruit&&i%4===0;
      const cap=salted?i%7===0:!drink&&!porridge&&i%4===0;
      if(cap){
        const size=scale*(dried?.70+.23*cook:1-.13*cook);
        piece(x,y+.022,z,.126*size,.065*size,.117*size,a,salted?'#b08c5d':dried?'#854221':'#a35a29');
        piece(x+.012,y+.063*size,z,.049*size,.040*size,.041*size,a,'#f4d9a7');
      }else{
        const bean=grainId==='food-beans';
        const w=(berry?.071:bean?.080:grainId==='food-rice'?.063:.082)*scale;
        piece(x,y,z,w,w*(berry?.87:bean?.68:.39),w*(berry?.95:bean?.79:.57),a,
          berry?i%3?'#a82343':'#57283b':ingredients[grainId][i%2]);
      }
    }
    if(!serving&&seconds>0){
      const simmer=ramp(progress,.12,.48)*(1-.45*ramp(progress,.80,1));
      const bubbles=porridge?4:drink?3:7;
      for(let i=0;i<bubbles;i++){
        const t=(seconds*(porridge?.77:1.29)+i*.382)%1,a=i*3.818+.24*swirl;
        const rad=.31+.20*Math.sin(i*1.6);
        const w=(.04+.024*Math.sin(i*3.8))*simmer*ramp(t,0,.73)*(1-ramp(t,.76,1));
        piece(Math.sin(a)*rad,w*.4,Math.cos(a)*rad,w,w*.81,w,a,'#ffe7b2');
      }
    }
    layer.count=count;
    layer.instanceMatrix.needsUpdate=true;layer.instanceColor!.needsUpdate=true;
  }
  return {root,update,stats:()=>({visible:root.visible,key,count})};
}

/** Small contrasting flecks on the covered oat cake. Share the mesh between
 * baking and serving. No surface texture or configuration-specific cache. */
export function nutTopping(r:Resources){
  const nuts=r.own(new THREE.InstancedMesh(r.geometry('oat-cake-nuts',()=>new THREE.IcosahedronGeometry(.023,0)),r.own(foodSurface({color:'#8f4926'})),6));
  const dummy=new THREE.Object3D();
  for(let i=0;i<6;i++){
    const a=i*2.4,rad=.035+i*.019;
    dummy.position.set(rad*Math.cos(a),.03,rad*Math.sin(a));
    dummy.rotation.set(.2,a,.3);dummy.scale.set(1.4,.68,.8);dummy.updateMatrix();nuts.setMatrixAt(i,dummy.matrix);
  }
  nuts.name='hazelnut-pieces';return nuts;
}
