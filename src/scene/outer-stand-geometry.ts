import * as THREE from 'three';
import {RAINIER_TREE_ARCHETYPES} from '../content/rainier-ecology.ts';
import {CAMP_TREE_SPECIES} from '../content/camp-woodland.ts';
import {crownPigment,shadeCrown} from './crown-pigment.ts';
import {standIndividual,standRandom} from './outer-stand-field.ts';
import type {StandSpecies} from './outer-stand-field.ts';
import type {CrownSite as StandPoint} from './stand-plan.ts';

type Color=THREE.Color;
type Vertex={x:number;y:number;z:number;nx:number;ny:number;nz:number;color:Color;grove?:boolean};
const tau=Math.PI*2;
const localSpecies={
  pine:'douglas-fir',spruce:'hemlock',fir:'redcedar',oak:'bigleaf-maple',poplar:'red-alder',
} as const satisfies Record<StandSpecies,keyof typeof CAMP_TREE_SPECIES>;
const leafColors=Object.fromEntries(Object.entries(RAINIER_TREE_ARCHETYPES).map(([k,v])=>
  [k,new THREE.Color(v.leaf).lerp(new THREE.Color(CAMP_TREE_SPECIES[localSpecies[k as StandSpecies]].leaf),.52)]));
const trunkColors=Object.fromEntries(Object.entries(RAINIER_TREE_ARCHETYPES).map(([k,v])=>[k,new THREE.Color(v.trunk)]));
const groveDiagnostic=new THREE.Color('#f4b24b'),treeDiagnostic=new THREE.Color('#3eb395');
function cohortColor(p:StandPoint){
  // Keep regional pigment coherent across several crowns, with smaller changes
  // between neighbours. The shade curve is the one applied to camp boughs.
  const light=THREE.MathUtils.smoothstep(p.sky,.53,.97)-.5;
  const warm=THREE.MathUtils.clamp(.46+1.21*(p.groveTone-.5)+.17*(p.tone-.5)+.25*light,0,1);
  return crownPigment(leafColors[p.kind],warm,RAINIER_TREE_ARCHETYPES[p.kind].conifer)
    .multiplyScalar(.99+.38*light+.24*(.5-p.age)+.09*(.5-p.wet)+.12*(p.tone-.5)+.12*(p.opening-.5));
}
/** Each spatial batch shares its solid multi-crown groups between both index slices. */
export class StandMeshData{
  positions:number[]=[];normals:number[]=[];colors:number[]=[];
  detailed:number[]=[];shared:number[]=[];cheap:number[]=[];
  canopyArea=0;anchors=0;meanHeight=0;heightSquared=0;habitat=0;groves=0;groveTips=0;reliefGroups=0;reliefTriangles=0;debug=false;
  species:Record<string,number>={};
  vertex(p:Vertex){
    const i=this.positions.length/3;
    this.positions.push(p.x,p.y,p.z);this.normals.push(p.nx,p.ny,p.nz);
    const color=this.debug?(p.grove?groveDiagnostic:treeDiagnostic):p.color;
    this.colors.push(Math.round(Math.min(1,color.r)*255),Math.round(Math.min(1,color.g)*255),Math.round(Math.min(1,color.b)*255));
    return i;
  }
  finish(light?:Uint16Array){
    const g=new THREE.BufferGeometry(),bytesPerColor=Uint8Array.from(this.colors);
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3));
    g.setAttribute('normal',new THREE.BufferAttribute(Int8Array.from(this.normals,v=>Math.round(127*v)),3,true));
    g.setAttribute('color',new THREE.BufferAttribute(bytesPerColor,3,true));

    if(light)g.setAttribute('standHorizon',new THREE.BufferAttribute(light,1));
    g.setIndex([...this.detailed,...this.shared,...this.cheap]);
    g.computeBoundingSphere();g.computeBoundingBox();
    return g;
  }
}

// The distant and detailed slices use the very same stem, leading shoot and
// lower boughs. Extra sprays only occupy the gaps between these fixed anchors.
// Each tier has its own sweep and height variation, including at the treeline.
function addCrown(mesh:StandMeshData,p:StandPoint,fringe:boolean){
  const pine=p.kind==='pine',cedar=p.kind==='fir',broad=!RAINIER_TREE_ARCHETYPES[p.kind].conifer;
  const blend=THREE.MathUtils.smoothstep(Math.hypot(p.x,p.z),86,200);
  const h=p.treeHeight*(fringe?(.60+.31*p.habitat)*(.86+.28*standRandom(p.i,p.j,211)):1);
  const r=p.treeWidth*(fringe?(1.06+.39*p.habitat)*(.75+.25*blend):.85+.15*blend);
  const phase=Math.fround(standIndividual(p.i,p.j,fringe));
  const extra=p.extent<315+90*p.tone,edge=p.extent<151+74*phase;
  const base=cohortColor(p),trunk=trunkColors[p.kind];
  const dark=shadeCrown(base.clone(),.08),mid=shadeCrown(base.clone(),.52),light=shadeCrown(base.clone(),.96);
  const lean=r*(.06+.19*p.tone),lx=lean*Math.cos(p.angle),lz=lean*Math.sin(p.angle);
  const lift=(phase-.5)*.33+.14*(p.age-.48);
  function vertex(x:number,y:number,z:number,nx:number,ny:number,nz:number,color:Color){
    // Offset the lower whorls without moving the planted footprint or apex.
    const rise=broad||y<=0||y>=1?y:y+lift*4*y*(1-y);
    return mesh.vertex({x:p.x+x+lx*y*y,y:p.y+h*rise,z:p.z+z+lz*y*y,nx,ny,nz,color});
  }
  if(fringe||p.extent<380||(p.extent<480&&p.closure<.35)){
    const foot:number[]=[],thickness=Math.min(r*(pine?.14:.12),h*.036);
    const tip=vertex(0,pine?.89:broad?.71:.75,0,0,1,0,trunk);
    for(let k=0;k<3;k++){
      const a=p.angle+k*tau/3,x=Math.cos(a),z=Math.sin(a);
      foot.push(vertex(x*thickness,-.23/h,z*thickness,x,0,z,trunk));
    }
    for(let k=0;k<3;k++)mesh.shared.push(foot[k],tip,foot[(k+1)%3]);
  }

  // Each spray is rooted on the stem. Displacing centre, rim and tip together
  // produces one-sided branch fans on Douglas-firs and large leafy side lobes.
  function spray(indices:number[],yaw:number,level:number,top:number,width:number,
    sides:number,offset=0,belly=0){
    const a=p.angle+yaw,dx=Math.cos(a),dz=Math.sin(a),rim:number[]=[];
    const rounded=broad&&edge,shoulder:number[]=[];
    const cx=dx*r*offset,cz=dz*r*offset;
    const crest=vertex(cx,top,cz,0,1,0,top>.7?light:mid);
    const low=belly>0?vertex(cx*.75,level-belly,cz*.75,0,-1,0,dark):-1;
    for(let k=0;k<sides;k++){
      const u=a+tau*k/sides,x=Math.cos(u),z=Math.sin(u);
      const sweep=Math.cos(2*u+a+p.tone*5);
      const depth=width*r*(1+.12*sweep+.077*Math.sin(3*u+phase*4));
      const dip=sweep*(cedar?.047:.031)+.016*Math.sin(3*u-a);
      rim.push(vertex(cx+x*depth,level-dip,cz+z*depth*.93,.914*x,.405,.914*z,
        belly>0?mid:dip>.01?dark:base));
      if(rounded){
        const y=level+(top-level)*.65-.40*dip;
        shoulder.push(vertex(cx+.76*x*depth,y,cz+.71*z*depth,.661*x,.75,.661*z,light));
      }
    }
    for(let k=0;k<sides;k++){
      const j=(k+1)%sides;
      if(rounded){
        indices.push(rim[k],shoulder[k],rim[j],rim[j],shoulder[k],shoulder[j],shoulder[k],crest,shoulder[j]);
      }else indices.push(rim[k],crest,rim[j]);
      if(low!==-1)indices.push(rim[j],low,rim[k]);
    }
  }
  if(broad){
    // Broadleaf crowns keep a rounded underside and offset upper shoulder.
    const level=p.kind==='oak'?.46:.53;
    spray(mesh.shared,0,level,.83,.87,edge?5:4,.21,.19);
    spray(mesh.shared,2.72,level+.12,1,.69,4,.29);
    if(extra)spray(mesh.detailed,4.54,level+.025,.87,.60,4,.42);
  }else if(pine){
    // A raised crown has an exposed bole and fans on alternating sides.
    const split=.42+.11*phase;
    spray(mesh.shared,0,split,split+.22,.69,4,.38,edge?.057:0);
    spray(mesh.shared,2.65,split+.13,split+.36,.74,4,.31,edge?.057:0);
    spray(mesh.shared,1.37,.73,1,.52,edge?5:4,.02);
    if(extra)spray(mesh.detailed,4.82,split+.09,.78,.58,4,.41);
    if(edge)spray(mesh.detailed,1.15,split+.06,.73,.51,4,.44);
  }else{
    const skirt=(cedar?.16:.22)+.065*p.tone;
    const tip=.48+.08*phase;
    spray(mesh.shared,0,skirt,tip+.14,1,edge?8:4);
    spray(mesh.shared,1.26,tip,1,cedar?.67:.60,edge?5:4,.055);
    if(extra)spray(mesh.detailed,.59,skirt+.15,tip+.25,.84,edge?6:4,-.06);
    if(edge)spray(mesh.detailed,2.19,.69,.94,.51,4,.06);
  }
  mesh.anchors++;mesh.habitat+=p.habitat;mesh.meanHeight+=h;mesh.heightSquared+=h*h;
  mesh.species[p.kind]=(mesh.species[p.kind]??0)+1;
  return {x:p.x,z:p.z,radius:r,height:h};
}

export function addStandTree(mesh:StandMeshData,p:StandPoint){return addCrown(mesh,p,false);}
export function addFringeCrown(mesh:StandMeshData,p:StandPoint){return addCrown(mesh,p,true);}
/** A single ecological group carries a dominant leader and several competing
 * crowns. The shaded valleys between tips and the notched outer edge are real
 * triangles with ground sampled at each crown. Adjacent groups never share a
 * sheet, and the open floor between them always remains the original terrain. */
export function addStandGrove(mesh:StandMeshData,p:StandPoint,radius:number,sample:(x:number,z:number)=>number){
  const seed=(s:number)=>standRandom(p.i,p.j,s);
  const tips=3+Math.floor(seed(2689)*(p.extent>620?1.34:3));
  const major=radius*(.90+.18*seed(2693)),minor=radius*(.64+.27*seed(2699));
  // These crowns fill the lower canopy below the independent leaders.
  // A compact stand cannot support a cluster of full-height emergents: ease
  // height towards the patch width, without cutting the peaks at a plane.
  const potential=p.treeHeight*(.58+.40*seed(2707)+.08*p.habitat);
  const ceiling=radius*(1+.79*p.age);
  const h=potential/Math.hypot(1,potential/ceiling),angle=p.angle,c=Math.cos(angle),s=Math.sin(angle);
  const base=cohortColor(p),tone=shadeCrown(base.clone(),.07),wood=trunkColors[p.kind];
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
  const lit=shadeCrown(base.clone(),1);
  const centerHeight=h*(.81+.38*seed(2711));
  const center=node(1,.082,centerHeight,.97,lit);
  // Beyond reachable land, reduce the under-canopy to a single shaded
  // height patch. Keep every notch of the original footprint. Stagger the
  // representation by group, so neither a camera move nor a tile boundary
  // changes the outline. Each lobed perimeter carries its own baked shade.
  const relief=p.extent>360+132*seed(3557);
  if(relief){
    const rim:number[]=[];
    for(let i=0;i<tips;i++){
      const a=i*tau/tips,mid=(i+.42+.16*seed(2789+i))*tau/tips,tint=seed(2731+i);
      const at=position(a,.66+.17*tint),out=position(mid,.87+.13*tint);
      rim.push(node(a,.66+.17*tint,h*(.14+.19*tint),.43,tone),
        node(mid,.87+.13*tint,h*(.27+.35*seed(2753+i)),.74,
          shadeCrown(base.clone(),.32+.32*tint)));
      const next=position((i+1)%tips*tau/tips,.66+.17*seed(2731+(i+1)%tips));
      for(const v of [at,next])mesh.canopyArea+=.5*Math.abs((v.x-p.x)*(out.z-p.z)-(v.z-p.z)*(out.x-p.x));
    }
    for(let i=0;i<rim.length;i++)indices.push(rim[i],center,rim[(i+1)%rim.length]);
    mesh.groves++;mesh.groveTips+=tips+1;mesh.reliefGroups++;mesh.reliefTriangles+=rim.length;
    return {x:p.x,z:p.z,radius:Math.sqrt(major*minor)*.82,height:h*.83};
  }
  const crownRing:number[]=[];
  const rounded=p.extent<147+115*seed(2783);
  const saddle:number[]=[],notch:number[]=[],shoulder:number[]=[],peak:number[]=[],heights:number[]=[];
  // Bring two shoulders out from a shoot towards its neighbouring notches.
  // Ground samples under both keep them on the same slope as their crown.
  function bevel(i:number,j:number,t:number){
    const v=mesh.positions,k=3*peak[i],l=3*notch[j],m=3*shoulder[i];
    const width=.22+.16*t;
    const dx=v[l]-v[k],dz=v[l+2]-v[k+2];
    const x=v[k]+width*dx+.12*(v[m]-v[k]),z=v[k+2]+width*dz+.12*(v[m+2]-v[k+2]);
    const scale=.72/Math.hypot(dx,dz);
    return mesh.vertex({x,y:sample(x,z)+heights[i]*(.73+.18*t),z,nx:dx*scale,ny:.694,nz:dz*scale,color:base,grove:true});
  }
  for(let i=0;i<tips;i++){
    const a=i*tau/tips,mid=(i+.42+.16*seed(2789+i))*tau/tips,tint=seed(2731+i);
    const local=shadeCrown(base.clone().multiplyScalar(.81+.31*tint),.77+.19*tint);
    saddle.push(node(a,.28+.10*tint,h*(.37+.20*tint),.48,tone));
    if(rounded){
      // Clip the steepest central spire with a shoulder on the existing
      // saddle rays. Keeping this point on the edge preserves the top view.
      const t=.40+.23*seed(2857+i);
      const a0=3*center,a1=3*saddle[i],v=mesh.positions;
      const x=v[a0]+t*(v[a1]-v[a0]),z=v[a0+2]+t*(v[a1+2]-v[a0+2]);
      crownRing.push(mesh.vertex({x,z,y:sample(x,z)+centerHeight*(.99-.23*t),
        nx:.6*Math.cos(angle+a),ny:.8,nz:.6*Math.sin(angle+a),color:base,grove:true}));
    }
    notch.push(node(a,.66+.17*tint,h*(.12+.16*tint),.26,tone));
    shoulder.push(node(mid,.87+.13*tint,h*(.22+.22*seed(2753+i)),.43,base));
    heights.push(h*(.63+.47*seed(2777+i)));
    peak.push(node(mid,.51+.13*tint,heights[i],.94,local));
    if(p.extent<320&&i%2===0)upright(mid,.51+.13*tint,h*.53);
  }
  if(p.extent<320)upright(1,.082,h*.67);
  for(let i=0;i<tips;i++){
    const n=(i+1)%tips;
    // Accumulate the irregular ring's actual plan area, counting overlapping groups.
    for(const j of [i,n]){
      const a=3*notch[j],b=3*shoulder[i],v=mesh.positions;
      mesh.canopyArea+=.5*Math.abs((v[a]-p.x)*(v[b+2]-p.z)-(v[b]-p.x)*(v[a+2]-p.z));
    }
    if(rounded){
      indices.push(saddle[i],crownRing[i],saddle[n],saddle[n],crownRing[i],crownRing[n],
        crownRing[i],center,crownRing[n]);
    }else indices.push(saddle[i],center,saddle[n]);
    indices.push(saddle[i],saddle[n],peak[i]);
    // Stagger the transition over different crowns instead of drawing a
    // boundary in the hillside between the two silhouette resolutions.
    if(p.extent<210+145*seed(2819+i)){
      const left=bevel(i,i,seed(2827+i)),right=bevel(i,n,seed(2837+i));
      indices.push(notch[i],saddle[i],left,left,saddle[i],peak[i],
        peak[i],saddle[n],right,right,saddle[n],notch[n],
        notch[i],left,shoulder[i],left,peak[i],shoulder[i],
        shoulder[i],peak[i],right,shoulder[i],right,notch[n]);
    }else{
      indices.push(notch[i],saddle[i],peak[i],peak[i],saddle[n],notch[n],
        notch[i],peak[i],shoulder[i],shoulder[i],peak[i],notch[n]);
    }
  }
  mesh.groves++;mesh.groveTips+=tips+1;
  return {x:p.x,z:p.z,radius:Math.sqrt(major*minor)*.82,height:h*.83};
}
