import * as THREE from 'three';
import {RAINIER_TREE_ARCHETYPES} from '../content/rainier-ecology.ts';
import {standRandom} from './outer-stand-field.ts';
import type {StandPoint} from './outer-stand-field.ts';

type Color=THREE.Color;
type Vertex={x:number;y:number;z:number;nx:number;ny:number;nz:number;color:Color;grove?:boolean};
const tau=Math.PI*2;
const leafColors=Object.fromEntries(Object.entries(RAINIER_TREE_ARCHETYPES).map(([k,v])=>[k,new THREE.Color(v.leaf)]));
const trunkColors=Object.fromEntries(Object.entries(RAINIER_TREE_ARCHETYPES).map(([k,v])=>[k,new THREE.Color(v.trunk)]));
const temp=new THREE.Color(),groveDiagnostic=new THREE.Color('#f4b24b'),treeDiagnostic=new THREE.Color('#3eb395');
const coolNeedles=new THREE.Color('#375e59'),sunNeedles=new THREE.Color('#829548');
const copperMaple=new THREE.Color('#ad9957'),youngLeaves=new THREE.Color('#99b86d');
function cohortColor(p:StandPoint){
  const broad=!RAINIER_TREE_ARCHETYPES[p.kind].conifer;
  const color=leafColors[p.kind].clone();
  if(broad)color.lerp(p.kind==='oak'?copperMaple:youngLeaves,.24+.51*p.groveTone);
  else color.lerp(coolNeedles,.48*(1-p.groveTone)).lerp(sunNeedles,.49*p.groveTone+.12*p.age);
  return color.multiplyScalar(.86+.25*p.groveTone+.13*p.tone);
}

/** Each spatial batch shares its solid multi-crown groups between both index slices. */
export class StandMeshData{
  positions:number[]=[];normals:number[]=[];colors:number[]=[];
  detailed:number[]=[];shared:number[]=[];cheap:number[]=[];
  canopyArea=0;anchors=0;meanHeight=0;heightSquared=0;habitat=0;groves=0;groveTips=0;debug=false;
  species:Record<string,number>={};
  vertex(p:Vertex){
    const i=this.positions.length/3;
    this.positions.push(p.x,p.y,p.z);this.normals.push(p.nx,p.ny,p.nz);
    const color=this.debug?(p.grove?groveDiagnostic:treeDiagnostic):p.color;
    this.colors.push(Math.round(Math.min(1,color.r)*255),Math.round(Math.min(1,color.g)*255),Math.round(Math.min(1,color.b)*255));
    return i;
  }
  finish(){
    const g=new THREE.BufferGeometry(),bytesPerColor=Uint8Array.from(this.colors);
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3));
    g.setAttribute('normal',new THREE.BufferAttribute(Int8Array.from(this.normals,v=>Math.round(127*v)),3,true));
    g.setAttribute('color',new THREE.BufferAttribute(bytesPerColor,3,true));

    g.setIndex([...this.detailed,...this.shared,...this.cheap]);
    g.computeBoundingSphere();g.computeBoundingBox();
    return g;
  }
}

function crown(mesh:StandMeshData,indices:number[],p:StandPoint,h:number,r:number,stem:boolean,detailed:boolean){
  const conifer=RAINIER_TREE_ARCHETYPES[p.kind].conifer;
  const pine=p.kind==='pine',broad=!conifer||pine,bent=p.kind==='spruce'?.12:.055;
  const tint=.86+.19*p.tone,baseColor=cohortColor(p);
  const put=(x:number,y:number,z:number,nx:number,ny:number,nz:number,color:Color,s:number)=>{
    const n=Math.hypot(nx,ny,nz);temp.copy(color).multiplyScalar(s);
    return mesh.vertex({x:p.x+x,y:p.y+y,z:p.z+z,nx:nx/n,ny:ny/n,nz:nz/n,color:temp});
  };
  function lobe(cx:number,cz:number,base:number,top:number,radius:number,sides:number,round:boolean){
    const rings:number[][]=[];
    const levels=round?[[base,.6,.66],[base+(top-base)*.42,1,.91],[base+(top-base)*.76,.75,1.01]]:[[base,1,.70]];
    for(const [y,width,light] of levels){
      const ring:number[]=[];
      for(let s=0;s<sides;s++){
        const angle=p.angle+tau*s/sides,c=Math.cos(angle),n=Math.sin(angle);
        const scale=width*radius*(1+.09*Math.sin(3*angle+p.tone*5));
        ring.push(put(cx+c*scale,y-.055*radius*Math.cos(2*angle),cz+n*scale*.91,c,round?.48:.39,n,baseColor,tint*light));
      }
      rings.push(ring);
    }
    for(let k=1;k<rings.length;k++)for(let s=0;s<sides;s++){
      const j=(s+1)%sides,a=rings[k-1],b=rings[k];
      indices.push(a[s],b[s],a[j],a[j],b[s],b[j]);
    }
    const peak=put(cx+r*bent,top,cz+.1*r,0,1,0,baseColor,tint*1.14),ring=rings[rings.length-1];
    for(let s=0;s<sides;s++)indices.push(ring[s],peak,ring[(s+1)%sides]);
  }
  if(stem){
    const bottom:number[]=[],upper:number[]=[];
    for(let i=0;i<3;i++){
      const a=p.angle+i*tau/3,x=Math.cos(a),z=Math.sin(a);
      bottom.push(put(x*r*.115,-.14,z*r*.115,x,0,z,trunkColors[p.kind],.80));
      upper.push(put(x*r*.068,h*.57,z*r*.068,x,0,z,trunkColors[p.kind],.97));
    }
    for(let i=0;i<3;i++){const n=(i+1)%3;indices.push(bottom[i],upper[i],bottom[n],bottom[n],upper[i],upper[n]);}
  }
  if(detailed&&broad){
    lobe(-r*.20,r*.10,h*(pine?.45:.29),h*.90,r*.94,5,true);
    lobe(r*.28,-r*.10,h*.54,h,r*.72,4,true);
  }else if(detailed){
    const base=p.kind==='fir'?.17:.24;
    lobe(0,0,h*base,h*.85,r,6,false);
    lobe(r*.07,0,h*.49,h,r*.74,5,false);
  }else{
    // Opaque sides and a true crown top also work from an overhead camera.
    lobe(0,0,h*(broad?.32:.21),h,r,broad?4:5,broad);
  }
}

export function addStandTree(mesh:StandMeshData,p:StandPoint){
  const isNear=p.extent<340,stem=p.extent<380||p.closure<.35;
  const index=isNear?mesh.cheap:mesh.shared;
  crown(mesh,index,p,p.treeHeight,p.treeWidth,stem&&p.extent<480,false);
  if(isNear)crown(mesh,mesh.detailed,p,p.treeHeight,p.treeWidth,stem,true);
  mesh.anchors++;mesh.habitat+=p.habitat;mesh.meanHeight+=p.treeHeight;mesh.heightSquared+=p.treeHeight**2;
  mesh.species[p.kind]=(mesh.species[p.kind]??0)+1;
}

const sunward=new THREE.Color('#879560'),deepCrown=new THREE.Color('#385640');

// Ground contact and a stem below the lowest whorl make the tree axis legible
// at the corners of the wide overhead lens. Fir/hemlock have separate skirts,
// Douglas-fir has a raised asymmetric crown, alder and maple have broad lobes.
export function addFringeCrown(mesh:StandMeshData,p:StandPoint){
  const broad=!RAINIER_TREE_ARCHETYPES[p.kind].conifer,pine=p.kind==='pine';
  const h=p.treeHeight*(.60+.31*p.habitat),r=p.treeWidth*(1.06+.39*p.habitat);
  const tone=.91+.20*p.tone+.11*Math.sin(p.x*.035+p.z*.025);
  const leaf=cohortColor(p).lerp(sunward,.045+.08*p.tone);
  function vertex(x:number,y:number,z:number,nx:number,ny:number,nz:number,color:Color){
    return mesh.vertex({x:p.x+x,y:p.y+y,z:p.z+z,nx,ny,nz,color});
  }
  function tier(idx:number[],cx:number,cz:number,bottom:number,top:number,width:number,sides:number,yaw:number,rounded=false){
    const lower:number[]=[],upper:number[]=[];
    const light=leaf.clone().multiplyScalar(tone),shadow=leaf.clone().lerp(deepCrown,.5).multiplyScalar(tone*.81);
    for(let k=0;k<sides;k++){
      const a=p.angle+yaw+tau*k/sides,x=Math.cos(a),z=Math.sin(a);
      const depth=width*(1+.14*Math.sin(3*a+.7));
      const skirtY=bottom+h*.028*Math.sin(2.5*a+.4);
      lower.push(vertex(cx+x*depth,skirtY,cz+z*depth*.91,.90*x,.43,.90*z,shadow));
      if(rounded)upper.push(vertex(cx+x*depth*.87,skirtY+(top-bottom)*.58,cz+z*depth*.78,.68*x,.73,.68*z,light));
    }
    const rim=rounded?upper:lower;
    const peak=vertex(cx+width*(p.kind==='spruce'?.12:.045),top,cz+.06*width,0,1,0,light);
    for(let k=0;k<sides;k++){
      const n=(k+1)%sides;
      if(rounded)idx.push(lower[k],upper[k],lower[n],lower[n],upper[k],upper[n]);
      idx.push(rim[k],peak,rim[n]);
    }
  }
  // A tiny tapered three-sided stem is shared by both crown index slices.
  // Its base sinks into the authoritative terrain triangle.
  const stemFoot:number[]=[];
  const trunk=trunkColors[p.kind],stemRadius=r*(pine?.143:.124),stemHeight=h*(pine||broad?.84:.66);
  // The thin upper end is hidden inside the crown. One shared apex keeps
  // the rooted tapered stem at three faces even in the most distant pass.
  const stemTop=vertex(0,stemHeight,0,0,1,0,trunk);
  for(let k=0;k<3;k++){
    const a=p.angle+k*tau/3,x=Math.cos(a),z=Math.sin(a);
    stemFoot.push(vertex(x*stemRadius,-.23,z*stemRadius,x,0,z,trunk));
  }
  for(let k=0;k<3;k++){
    const n=(k+1)%3;mesh.shared.push(stemFoot[k],stemTop,stemFoot[n]);
  }
  const near=p.extent<360,cheap=near?mesh.cheap:mesh.shared;
  if(broad||pine){
    tier(cheap,-r*.12,0,h*(pine?.37:.29),h,r,4,0,true);
    if(near){
      tier(mesh.detailed,-r*.23,r*.1,h*(pine?.39:.27),h*.82,r*.87,4,0,true);
      tier(mesh.detailed,r*.21,-r*.12,h*.54,h,r*.72,4,.45,true);
    }
  }else{
    const base=h*(p.kind==='fir'?.18:.24);
    tier(cheap,0,0,base,h*.69,r,4,.12);
    tier(cheap,r*.035,0,h*.44,h,r*.68,4,.71);
    if(near){
      tier(mesh.detailed,-r*.05,0,base,h*.60,r,5,0);
      tier(mesh.detailed,r*.05,0,h*.37,h*.79,r*.86,5,.53);
      tier(mesh.detailed,r*.08,-r*.04,h*.60,h,r*.54,4,.17);
    }
  }
  mesh.anchors++;mesh.habitat+=p.habitat;mesh.meanHeight+=h;mesh.heightSquared+=h*h;
  mesh.species[p.kind]=(mesh.species[p.kind]??0)+1;
  return {x:p.x,z:p.z,radius:r,height:h};
}

/** A single ecological group carries a dominant leader and several competing
 * crowns. The shaded valleys between tips and the notched outer edge are real
 * triangles with ground sampled at each crown. Adjacent groups never share a
 * sheet, and the open floor between them always remains the original terrain. */
export function addStandGrove(mesh:StandMeshData,p:StandPoint,radius:number,sample:(x:number,z:number)=>number){
  const seed=(s:number)=>standRandom(p.i,p.j,s);
  const tips=p.extent>620?3+Math.floor(seed(2689)*2):4+Math.floor(seed(2689)*3);
  const major=radius*(.90+.18*seed(2693)),minor=radius*(.64+.27*seed(2699));
  const h=p.treeHeight*(.79+.26*seed(2707)),angle=p.angle,c=Math.cos(angle),s=Math.sin(angle);
  const base=cohortColor(p),tone=base.clone().lerp(deepCrown,.45),wood=trunkColors[p.kind];
  const indices=mesh.shared;
  function position(a:number,r:number){
    const u=Math.cos(a)*r*major,v=Math.sin(a)*r*minor;
    return {x:p.x+c*u-s*v,z:p.z+s*u+c*v};
  }
  function node(a:number,r:number,height:number,nY:number,color:Color){
    const at=position(a,r),len=Math.sqrt(1-nY*nY);
    return mesh.vertex({x:at.x,y:sample(at.x,at.z)+height,z:at.z,
      nx:Math.cos(a+angle)*len,ny:nY,nz:Math.sin(a+angle)*len,color,grove:true});
  }
  function upright(a:number,r:number,top:number){
    const at=position(a,r),y=sample(at.x,at.z),stemRadius=.15+top*.012,foot:number[]=[];
    const apex=mesh.vertex({x:at.x,y:y+top,z:at.z,nx:0,ny:1,nz:0,color:wood,grove:true});
    for(let i=0;i<3;i++){
      const t=p.angle+i*tau/3,dx=Math.cos(t),dz=Math.sin(t);
      foot.push(mesh.vertex({x:at.x+dx*stemRadius,y:y-.16,z:at.z+dz*stemRadius,nx:dx,ny:0,nz:dz,color:wood,grove:true}));
    }
    for(let i=0;i<3;i++)indices.push(foot[i],apex,foot[(i+1)%3]);
  }
  const lit=base.clone().lerp(sunward,.13+.18*p.groveTone);
  const center=node(1,.082,h*(1.10+.22*seed(2711)),.97,lit);
  const saddle:number[]=[],notch:number[]=[],shoulder:number[]=[],peak:number[]=[];
  for(let i=0;i<tips;i++){
    const a=i*tau/tips,mid=(i+.49)*tau/tips,tint=seed(2731+i);
    const local=base.clone().lerp(p.kind==='oak'?copperMaple:sunNeedles,.13+.25*tint);
    saddle.push(node(a,.25+.06*tint,h*(.36+.17*tint),.48,tone));
    notch.push(node(a,.62+.10*tint,h*(.14+.12*tint),.26,tone));
    shoulder.push(node(mid,.90+.10*tint,h*(.17+.14*seed(2753+i)),.43,base));
    peak.push(node(mid+.075,.55+.10*tint,h*(.71+.39*seed(2777+i)),.94,local));
    if(p.extent<320&&i%2===0)upright(mid,.55+.10*tint,h*.58);
  }
  if(p.extent<320)upright(1,.082,h*.67);
  for(let i=0;i<tips;i++){
    const n=(i+1)%tips;
    indices.push(saddle[i],center,saddle[n],saddle[i],saddle[n],peak[i],
      notch[i],saddle[i],peak[i],peak[i],saddle[n],notch[n],
      notch[i],peak[i],shoulder[i],shoulder[i],peak[i],notch[n]);
  }
  mesh.groves++;mesh.groveTips+=tips+1;
  // Sum of individual group footprints, explicitly including overlaps.
  mesh.canopyArea+=Math.PI*major*minor*.74;
  return {x:p.x,z:p.z,radius:Math.sqrt(major*minor)*.82,height:h*.83};
}
