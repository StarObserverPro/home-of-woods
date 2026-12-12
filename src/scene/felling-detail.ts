import * as THREE from 'three';
import {FORESTRY_TIMING as timing} from '../content/forestry.ts';
import type {Tree} from '../world/layout.ts';
import {CUT,ramp} from './actions/motion.js';
import type {createTree} from './actions/tree.js';
import type {WoodSegment} from './branch-attachment.ts';
import {V,vegetationNoise} from './expedition-vegetation-geometry.ts';
import type {Resources} from './resources.ts';

type Parts = ReturnType<typeof createTree>;
type Surface = THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
type Point = THREE.Vector3;
type Tint = THREE.Color;
const TAU = 2*Math.PI;

/** One opaque draw per height band. Each facet retracts into the real piece
 * of wood supporting it. No alpha sorting, shader variants or per-leaf nodes. */
class Band {
  positions:number[]=[];
  anchors:number[]=[];
  colours:number[]=[];
  indices:number[]=[];
  vertex(p:Point,anchor:Point,tint:Tint,light=1){
    this.positions.push(p.x,p.y,p.z);
    this.anchors.push(anchor.x,anchor.y,anchor.z);
    this.colours.push(tint.r*light,tint.g*light,tint.b*light);
    return this.positions.length/3-1;
  }
  finish(name:string,parent:THREE.Group,material:THREE.Material,resources:Resources){
    const geometry=resources.own(new THREE.BufferGeometry());
    const position=new THREE.Float32BufferAttribute(this.positions,3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position',position);
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(this.colours,3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name='felling-detail-'+name;
    mesh.receiveShadow=true;
    parent.add(mesh);
    const anchors=new Float32Array(this.anchors),full=position.array.slice();
    let last=1;
    return {
      triangles:geometry.index!.count/3,
      bytes:geometry.index!.array.byteLength+full.byteLength*5, // positions, normals, colour and two poses
      pose(amount:number){
        if(amount===last)return;
        last=amount;
        if(amount===1)position.array.set(full);
        else for(let i=0;i<full.length;i++)position.array[i]=anchors[i]+(full[i]-anchors[i])*amount;
        position.needsUpdate=true;
      },
      dispose(){
        mesh.removeFromParent();
        resources.releaseOwned(geometry);
      },
    };
  }
}

/** Sample the actual polygonal cross-section in the adapter's local frame.
 * Never raycast the live scene, whose yaw and scale include the felling line. */
function barkRelief(band:Band,parts:Parts,lower:boolean,alder:boolean,random:()=>number){
  const collar=parts.root.getObjectByName(lower?'lower-cut-ring':'upper-cut-ring') as Surface;
  const bole=parts.upper.getObjectByName('exposed-bole') as Surface;
  // Read the sleeve once. Only test facets spanning each sample's height,
  // without computing unnecessary UVs, hit normals or scene transforms.
  const faces:{a:Point;b:Point;c:Point;lo:number;hi:number}[]=[];
  for(const {geometry} of lower?[collar]:[collar,bole]){
    const p=geometry.getAttribute('position'),index=geometry.index;
    const point=(i:number)=>V().fromBufferAttribute(p,index?index.getX(i):i);
    for(let i=0;i<(index?.count??p.count);i+=3){
      const a=point(i),b=point(i+1),c=point(i+2);
      const lo=Math.min(a.y,b.y,c.y),hi=Math.max(a.y,b.y,c.y);
      if(lo<3.86&&hi>0)faces.push({a,b,c,lo,hi});
    }
  }
  const ray=new THREE.Ray(),tint=bole.material.color;
  function sample(angle:number,y:number,depth:number){
    ray.origin.set(0,y,0);
    ray.direction.set(Math.cos(angle),0,Math.sin(angle));
    const p=V();
    for(const {a,b,c,lo,hi} of faces){
      if(y>=lo&&y<=hi&&ray.intersectTriangle(a,b,c,false,p))return p.addScaledVector(ray.direction,depth);
    }
  }
  // Tapered, broken flutes, with occasional short dark branch scars. Keep
  // both contact rings clear, including where the front notch opens up.
  const count=lower?24:60;
  for(let i=0;i<count;i++){
    const foot=lower&&i<8,scar=i%9===4,angle=i*2.399963+random()*.24;
    const height=(.42+random()*.58)*(scar?.09:alder?.063:foot?.16:lower?.33:.49);
    const width=(.55+random()*.45)*(scar||alder?.24:.145);
    const bottom=lower?(foot?.06:.24):CUT.height+.24,top=lower?(foot?.24:CUT.height-.23):3.86;
    const y=bottom+height*.5+random()*(top-bottom-height);
    const lean=(random()-.5)*width;
    const center=sample(angle,y,0),base=sample(angle-lean,y-height*.5,-.001);
    const left=sample(angle-width,y-height*.15,-.001),right=sample(angle+width,y+height*.08,-.001);
    const tip=sample(angle+lean,y+height*.5,-.001);
    if(!center||!base||!left||!right||!tip)continue;
    const ridge=center.clone().addScaledVector(V(Math.cos(angle),0,Math.sin(angle)),scar?.004:.008);
    const mid=band.vertex(ridge,center,tint,scar||alder?.51:.74+random()*.42);
    const a=band.vertex(base,center,tint,.86),b=band.vertex(left,center,tint,.51);
    const c=band.vertex(tip,center,tint,1.1),d=band.vertex(right,center,tint,1.25);
    band.indices.push(mid,a,b,mid,b,c,mid,c,d,mid,d,a);
  }
  if(lower)return;
  // A darker inset inside a raised lip where old limbs have shed.
  for(let i=0;i<6;i++){
    const angle=i*2.4+random()*.35,y=1.28+i*.34+random()*.12;
    const center=sample(angle,y,.003);
    if(!center)continue;
    const width=.16+random()*.10,height=.046+random()*.038;
    const eye=band.vertex(center,center,tint,.33);
    for(let j=0;j<8;j++){
      const a=j*TAU/8,da=width*Math.cos(a),dy=height*Math.sin(a);
      const lip=sample(angle+da*.56,y+dy*.56,.012)??center;
      const edge=sample(angle+da,y+dy,-.002)??center;
      const b=band.vertex(lip,center,tint,1.02+.32*Math.cos(a));
      const c=band.vertex(edge,center,tint,.72),next=eye+1+2*((j+1)%8);
      band.indices.push(eye,next,b,b,next,c,c,next,next+1);
    }
  }
}

/** A fork and its leaf pads share an anchor, so they stay joined even at
 * intermediate poses. The cross-section winds around the growth axis. */
function twig(band:Band,anchor:Point,start:Point,end:Point,radius:number,tint:Tint){
  const axis=end.clone().sub(start).normalize();
  const side=V(axis.z,0,-axis.x).normalize(),up=axis.clone().cross(side);
  const base=band.positions.length/3;
  for(let i=0;i<4;i++){
    const angle=i*TAU/4;
    const edge=side.clone().multiplyScalar(radius*Math.cos(angle)).addScaledVector(up,radius*Math.sin(angle));
    const rim=band.vertex(start.clone().add(edge),anchor,tint,1.08);
    band.vertex(end.clone().addScaledVector(edge,.44),anchor,tint,1.32);
    const next=base+2*((i+1)%4);
    band.indices.push(rim,next,rim+1,next,next+1,rim+1);
  }
}

function pad(band:Band,anchor:Point,start:Point,end:Point,width:number,needle:boolean,tint:Tint){
  const side=V(end.z-start.z,0,start.x-end.x).normalize();
  const base=band.vertex(start,anchor,tint,.77),tip=band.vertex(end,anchor,tint,1.26);
  const sides=needle?4:6;
  for(let ring=0;ring<2;ring++){
    const belly=start.clone().lerp(end,ring?.73:.31);
    const size=width*(ring&&needle?.65:1);
    for(let i=0;i<sides;i++){
      const a=i*TAU/sides+ring*.29+.16,high=Math.sin(a);
      const p=belly.clone().addScaledVector(side,Math.cos(a)*size);
      p.y+=size*(high*(needle?.59:.84)+(needle?.19:0));
      const rim=band.vertex(p,anchor,tint,.94+.09*high+.22*ring);
      const next=base+2+ring*sides+(i+1)%sides;
      if(!ring)band.indices.push(base,next,rim);
      else band.indices.push(tip,rim,next,rim-sides,next-sides,rim,next-sides,next,rim);
    }
  }
}

/** The first bough is mostly hidden inside the distant needle mass. Hang a
 * second fork from its actual socket and fan the tips out across its lower
 * rim. The shorter rear spray catches light between neighbouring whorls. */
function sprays(band:Band,tree:Tree,limb:WoodSegment,tip:Point,bark:Tint,leaf:Tint,random:()=>number){
  const anchor=V().fromArray(limb.a),axis=tip.clone().sub(anchor).setY(0);
  const span=axis.length();
  if(span<.18)return;
  axis.normalize();
  const side=V(axis.z,0,-axis.x),cedar=tree.woodland?.species==='redcedar';
  const floor=2.35/tree.scale;
  const point=(length:number,across:number,y:number)=>anchor.clone()
    .addScaledVector(axis,length*span).addScaledVector(side,across*span).setY(Math.max(floor,y));
  const depth=.16+.22*span;
  const joint=point(.48,(random()-.5)*.17,(anchor.y+tip.y)*.5-depth);
  const width=.106*span+.032;
  twig(band,anchor,anchor,joint,limb.radius*1.03,bark);
  for(const sign of [-1,1]){
    const y=tip.y-depth*(.79+random()*.24);
    const fork=point(.57+.13*random(),sign*.31,y);
    twig(band,anchor,joint,fork,limb.radius*.61,bark);
    const start=joint.clone().lerp(fork,.78);
    const dye=leaf.clone().multiplyScalar(.93+random()*.19);
    const droop=cedar?.14:.045;
    pad(band,anchor,start,point(1.12,sign*(.37+.14*random()),y-droop*span),width*1.44,true,dye);
    pad(band,anchor,start,point(.78,sign*(.74+.11*random()),y+depth*.22),width*1.14,true,dye);
    const light=dye.clone().lerp(new THREE.Color('#aac86c'),.14);
    pad(band,anchor,fork,point(.92,sign*.67,y-droop*span-depth*.06),width*.85,true,light);
    if(span>.35&&(!cedar||sign>0)){
      const flare=point(1.12+random()*.09,sign*.58,tip.y+depth*(.18+random()*.29));
      pad(band,anchor,start,flare,width*1.52,true,dye);
    }
    if(span>.53){
      const rear=anchor.clone().lerp(joint,.66);
      pad(band,anchor,rear,point(.33,sign*.69,joint.y+depth*.34),width*1.32,true,dye);
    }
  }
  const center=point(1.22,.03,tip.y-depth*(cedar?1.2:.93));
  pad(band,anchor,joint,center,width*1.63,true,leaf);
}

function boughs(band:Band,parts:Parts,tree:Tree,crown:Surface,high:boolean,random:()=>number){
  const segments=parts.root.userData.woodSegments as WoodSegment[];
  // Follow only outer fork segments, never the upright leader. The elbow
  // and the end are already scaled, leaned and rotated by createTree.
  const tips=segments.filter(s=>!segments.some(other=>other!==s&&s.b.every((v,k)=>Math.abs(other.a[k]-v)<.001)));
  tips.sort((a,b)=>a.b[1]-b.b[1]);
  const bark=(parts.upper.getObjectByName('exposed-bole') as Surface).material.color;
  const colours=crown.geometry.getAttribute('color');
  const average=new THREE.Color(0),sample=new THREE.Color();
  for(let i=0;i<48;i++)average.add(sample.fromBufferAttribute(colours,Math.floor(colours.count*i/48)));
  average.multiplyScalar(1/48);
  for(let i=0;i<tips.length;i++){
    if(high!==(i>=tips.length*.5))continue;
    const segment=tips[i],from=V().fromArray(segment.a),to=V().fromArray(segment.b);
    const leaf=new THREE.Color().fromBufferAttribute(colours,Math.floor(random()*colours.count));
    leaf.lerp(average,.57).multiplyScalar(tree.kind==='pine'?1.36:1.09);
    if(tree.kind==='pine'){
      const limb=segments.find(other=>segment.a.every((v,k)=>Math.abs(other.b[k]-v)<.001));
      if(limb)sprays(band,tree,limb,to,bark,leaf,random);
      continue;
    }
    const out=to.clone().sub(from).setY(0),span=out.length();
    if(span<.11)continue;
    out.normalize();
    const side=V(out.z,0,-out.x);
    // Broadleaf tips turn up, splitting into a pair of rounded lobes.
    for(const sign of [-1,1]){
      const anchor=from.clone().lerp(to,.22+sign*.15+random()*.09);
      const reach=Math.min(.69,span)*(.74+random()*.31);
      const end=anchor.clone().addScaledVector(side,sign*reach*.65).addScaledVector(out,reach*.48);
      end.y=anchor.y+reach*.52;
      const start=anchor.clone().lerp(end,.51);
      twig(band,anchor,anchor,start,segment.radius,bark);
      const tip=end.clone().addScaledVector(out,reach*.43).addScaledVector(side,sign*reach*.26);
      tip.y+=reach*.22;
      pad(band,anchor,start,tip,reach*.37,false,leaf);
      const lateral=end.clone().addScaledVector(side,sign*reach*.57).addScaledVector(out,-reach*.12);
      lateral.y+=reach*.04;
      pad(band,anchor,start,lateral,reach*.32,false,leaf.clone().multiplyScalar(.86));
      // Break the rim of the outer lobes without covering the twig fork.
      const spread=tree.woodland?.species==='bigleaf-maple'?.82:.6;
      const rim=to.clone().addScaledVector(out,spread*.81).addScaledVector(side,sign*spread*.68);
      rim.y-=spread*(.13+random()*.47);
      const shade=leaf.clone().multiplyScalar(1.04+random()*.19);
      pad(band,to,to,rim,spread*.37,false,shade);
      const bud=rim.clone().addScaledVector(side,sign*spread*.32).addScaledVector(out,-spread*.42);
      bud.y+=spread*.35;
      pad(band,to,to,bud,spread*.27,false,shade);
    }
  }
  // A close-up may reveal more structure but must keep the surveyed span.
  const positions=crown.geometry.getAttribute('position');
  let radius2=0;
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i)*crown.scale.x,z=positions.getZ(i)*crown.scale.z;
    radius2=Math.max(radius2,x*x+z*z);
  }
  for(let i=0;i<band.positions.length;i+=3){
    const r2=band.positions[i]**2+band.positions[i+2]**2;
    if(r2<=radius2)continue;
    const k=Math.sqrt(radius2/r2);
    band.positions[i]*=k;
    band.positions[i+2]*=k;
  }
}

// Start low and reach the leader when the survey camera finishes tilting up.
// Let the highest detail go first as the worker pulls back from the saw.
const layers=[
  {name:'butt',start:0,full:.11,retire:.51},
  {name:'bole',start:.045,full:.24,retire:.41},
  {name:'forks',start:.14,full:.38,retire:.18},
  {name:'tips',start:.26,full:.52,retire:.02},
] as const;

/** Called only for a committed cut. The cached standing models and the
 * dormant trees in the forest have no reference to this geometry. */
export function createFellingDetail(tree:Tree,parts:Parts,resources:Resources){
  const active=new Map<number,ReturnType<Band['finish']>>();
  // Only camp poles provide the measured segment graph and a vertex-colour
  // crown. Older imported GLBs keep their own authored surfaces intact.
  const crown=parts.crown.children[0] as Surface|undefined;
  let disposed=false;
  function build(i:number,crown:Surface){
    const band=new Band();
    let seed=Math.floor(tree.variant*1e6)+i*1000;
    const random=()=>vegetationNoise(seed++);
    if(i<2)barkRelief(band,parts,i===0,tree.woodland?.species==='red-alder',random);
    else boughs(band,parts,tree,crown,i===3,random);
    return band.finish(layers[i].name,i===0?parts.root:parts.upper,crown.material,resources);
  }
  function dispose(){
    disposed=true;
    for(const band of active.values())band.dispose();
    active.clear();
  }
  return {
    update(elapsed:number,reduced:boolean){
      if(disposed||tree.woodland?.layer!=='pole'||!crown?.geometry.hasAttribute('color'))return;
      if(resources.disposed||elapsed>=timing.fall.start){dispose();return;}
      const up=elapsed/timing.survey.seconds;
      const retreat=(elapsed-timing.retreat.start)/timing.retreat.seconds;
      for(let i=0;i<layers.length;i++){
        const {start,full,retire}=layers[i];
        const fade=ramp(up,start,full)*(1-ramp(retreat,retire,retire+.41));
        const amount=reduced?Number(fade>=.5):fade;
        let band=active.get(i);
        if(amount<=0){
          if(band){band.dispose();active.delete(i);}
          continue;
        }
        if(!band){band=build(i,crown);active.set(i,band);}
        band.pose(amount);
      }
    },
    dispose,
    stats(){
      let triangles=0,bytes=0;
      for(const band of active.values()){triangles+=band.triangles;bytes+=band.bytes;}
      return {draws:active.size,triangles,bytes};
    },
  };
}
