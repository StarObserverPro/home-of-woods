import {barkUV} from '../bark-surface.ts';
import {workingSeam,limbSections} from '../forestry-cut.ts';
import {cutEnd,tearingFibres} from '../tree-break.ts';
import * as T from 'three';
import {CUT,clamp,fallProgress,ramp} from './motion.js';

// Clip actual source triangles; upper tree keeps its original silhouette and materials.
export function clipAbove(source,y){
  const g=source.index?source.toNonIndexed():source.clone(),p=g.attributes.position,n=g.attributes.normal,out=[],norm=[];
  for(let i=0;i<p.count;i+=3){
    let poly=[0,1,2].map(k=>({p:new T.Vector3().fromBufferAttribute(p,i+k),n:new T.Vector3().fromBufferAttribute(n,i+k)})),next=[];
    for(let k=0;k<poly.length;k++){
      const a=poly[k],b=poly[(k+1)%poly.length],ina=a.p.y>=y,inb=b.p.y>=y;
      if(ina)next.push(a);
      if(ina!==inb){const f=(y-a.p.y)/(b.p.y-a.p.y);next.push({p:a.p.clone().lerp(b.p,f),n:a.n.clone().lerp(b.n,f).normalize()});}
    }
    for(let k=1;k<next.length-1;k++)for(const v of [next[0],next[k],next[k+1]]){out.push(...v.p);norm.push(...v.n);}
  }
  g.dispose();const result=new T.BufferGeometry();result.setAttribute('position',new T.Float32BufferAttribute(out,3));result.setAttribute('normal',new T.Float32BufferAttribute(norm,3));return result;
}

function surfaceGeometry(rings,cap=false){
  const positions=[],ids=[];for(const ring of rings)for(const v of ring)positions.push(...v);
  const N=rings[0].length;
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<N;i++){const a=j*N+i,b=j*N+(i+1)%N,c=b+N,d=a+N;ids.push(a,d,b,b,d,c);}
  if(cap){const center=new T.Vector3();rings.at(-1).forEach(v=>center.add(v));center.divideScalar(N);const ci=positions.length/3;positions.push(...center);for(let i=0;i<N;i++)ids.push(ci,(rings.length-1)*N+(i+1)%N,(rings.length-1)*N+i);}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setIndex(ids);g.computeVertexNormals();return g;
}
// The measured cut collar is shared with the original tree. Only selected
// reserve trees extend above it. This runs once, before the pose is cached.
function extendUpper(geometry,join,growth){
  const {position,normal}=geometry.attributes,n=new T.Vector3();
  for(let i=0;i<position.count;i++){
    const y=position.getY(i);
    if(y<=join)continue;
    position.setY(i,join+(y-join)*growth);
    n.set(normal.getX(i),normal.getY(i)/growth,normal.getZ(i)).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
  }
  if(geometry.boundingSphere)geometry.computeBoundingSphere();
  if(geometry.boundingBox)geometry.computeBoundingBox();
}

// A separate closure prevents the retained stump from keeping source clones,
// deformation buffers, landing samples or ground callbacks alive.
function stumpHandle(root,upper,crown,radius,pivot,keep,stats){
  const idle=()=>{};
  const handle={
    root,upper,crown,radius,pivot,
    beginCut:idle,update:idle,setGround:idle,setSlope:idle,
    stats:()=>stats,leaveStump:()=>handle,
    dispose(){root.removeFromParent();for(const item of keep)item.dispose();keep.clear();},
  };
  return handle;
}

export function createTree(source,kind,{staticOnly=false}={}){
  const root=new T.Group(),upper=new T.Group(),crown=new T.Group(),stump=new T.Group();root.add(stump,upper);upper.add(crown);
  const owned=new Set(),material=(color)=>{const m=new T.MeshStandardMaterial({color,roughness:.82,flatShading:true,side:T.DoubleSide});owned.add(m);return m;};
  const wood=staticOnly?null:material('#ffffff'),bark=material(kind==='pine'?'#82634a':'#8c7053');
  function add(g,m,parent){owned.add(g);const o=new T.Mesh(g,m);o.castShadow=o.receiveShadow=true;parent.add(o);return o;}
  source=source.clone(true);source.scale.multiplyScalar(.74);source.updateMatrixWorld(true);let trunk;
  source.traverse(o=>{if(o.isMesh&&/trunk/.test(o.name))trunk=o;});
  bark.color.copy(trunk.material.color);bark.roughness=trunk.material.roughness;bark.map=trunk.material.map;bark.normalMap=trunk.material.normalMap;
  const original=trunk.geometry.clone().applyMatrix4(trunk.matrixWorld);original.computeBoundingBox();
  const radius=source.userData.cutRadius??(kind==='pine'?.25:.28);
  // Cross-section ray samples retain the source trunk outline at the join (no floating sleeve).
  const section=[];const p=original.attributes.position,idx=original.index;
  for(let i=0;i<(idx?idx.count:p.count);i+=3){const vv=[0,1,2].map(k=>new T.Vector3().fromBufferAttribute(p,idx?idx.getX(i+k):i+k));for(let k=0;k<3;k++){const a=vv[k],b=vv[(k+1)%3];if((a.y<=CUT.join&&b.y>CUT.join)||(b.y<=CUT.join&&a.y>CUT.join))section.push(a.clone().lerp(b,(CUT.join-a.y)/(b.y-a.y)));}}
  section.sort((a,b)=>Math.atan2(a.z,a.x)-Math.atan2(b.z,b.x));
  const clean=section.filter((v,i)=>i===0||v.distanceTo(section[i-1])>1e-5);
  const radialScale=radius*.96/(clean.reduce((sum,v)=>sum+Math.hypot(v.x,v.z),0)/clean.length);
  const growth=source.userData.upperGrowth??1;
  root.userData.woodSegments=(source.userData.woodSegments??[]).map(segment=>{
    const transform=point=>{const v=new T.Vector3().fromArray(point).applyMatrix4(source.matrixWorld);v.x*=radialScale;v.z*=radialScale;
      if(growth>1&&v.y>CUT.join)v.y=CUT.join+(v.y-CUT.join)*growth;
      return v.toArray();};
    return {...segment,a:transform(segment.a),b:transform(segment.b),radius:segment.radius*.74*radialScale};
  });
  original.scale(radialScale,1,radialScale);clean.forEach(v=>{v.x*=radialScale;v.z*=radialScale;});
  if(wood)wood.vertexColors=true;
  const ring=(h,mul=1)=>clean.map((v,i)=>{const a=Math.atan2(v.z,v.x),r=radius*mul*(1+.065*Math.sin(a*3+.4)+.025*Math.sin(a*7));return new T.Vector3(Math.cos(a)*r,h,Math.sin(a)*r*.94);});
  const cutY=x=>CUT.height-.11*ramp(x/radius,.2,.95);
  const seamLower=ring(CUT.height).map(v=>v.setY(cutY(v.x))),seamUpper=ring(CUT.height).map(v=>v.setY(CUT.height+.11*ramp(v.x/radius,.2,.95)));
  const butt=add(surfaceGeometry([ring(-.12,1.65),ring(.06,1.45),ring(.24,1.12),ring(.5,1.02),seamLower]),bark,stump);
  butt.name='lower-cut-ring';butt.userData.cutRing=true;
  const cap=(parent,top)=>{
    if(staticOnly)return;
    const end=add(cutEnd(seamLower,radius,top,false),wood,parent);
    end.name=top?'butt-end-grain':'stump-end-grain';
    end.userData.treeActionInterior=end.userData.cutRing=true;
    return end;
  };
  const lowerCap=cap(stump,false),upperCap=cap(upper,true);
  const shoulder=add(surfaceGeometry([seamUpper,ring(1.18,.96),clean]),bark,upper);
  shoulder.name='upper-cut-ring';shoulder.userData.cutRing=true;
  const retained=clipAbove(original,CUT.join);original.dispose();const bole=add(retained,trunk.material,upper);bole.name='exposed-bole';
  if(growth>1)extendUpper(retained,CUT.join,growth);
  const leafMeshes=[];
  source.traverse(o=>{if(!o.isMesh||o===trunk)return;const c=o.clone();c.geometry=o.geometry;c.material=o.material;c.matrix.copy(o.matrixWorld);c.matrix.decompose(c.position,c.quaternion,c.scale);c.position.x*=radialScale;c.position.z*=radialScale;c.scale.x*=radialScale;c.scale.z*=radialScale;c.castShadow=c.receiveShadow=true;if(/crown|tier/.test(o.name)){c.geometry=o.geometry.clone();owned.add(c.geometry);
    if(growth>1)extendUpper(c.geometry,(CUT.join-c.position.y)/c.scale.y,growth);
    leafMeshes.push({mesh:c,positions:c.geometry.attributes.position.array.slice(),normals:c.geometry.attributes.normal.array.slice(),deformed:false});crown.add(c);}else upper.add(c);});
  const pivot=new T.Vector3(radius*.18,CUT.height,0);
  const collar=add(surfaceGeometry([ring(CUT.height-.13,1.008),ring(CUT.height+.15,1.008)]),bark,root);
  collar.name='cut-collar';
  const marks=new T.Group();root.add(marks);const mark=(pos,color)=>{const o=add(new T.SphereGeometry(.065,10,8),material(color),marks);o.position.copy(pos);return o;};
  let centerMark;
  if(!staticOnly){mark(new T.Vector3(0,0,0),'#398ed3');mark(pivot,'#e76d39');centerMark=mark(new T.Vector3(0,3.4,0),'#f2d044');}
  const samples=[];upper.updateMatrixWorld(true);if(!staticOnly)upper.traverse(o=>{if(o.isMesh&&!o.userData.treeActionInterior&&o.parent!==crown&&o.name!=='wood-branch'){const a=o.geometry.attributes.position;for(let i=0;i<a.count;i++)samples.push(new T.Vector3().fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld));}});
  let slope=0,crossSlope=0,groundAt=null,landing=1.5,landShift=new T.Vector3();
  const ground=(x,z)=>groundAt?groundAt(x,z):slope*x+crossSlope*z;
  function solveLanding(){
    // Static forest baking never falls. It retains the exact exterior below,
    // while cut caps, hinge fibres, anchors and terrain landing belong to the
    // separately created action tree.
    if(staticOnly)return;
    // Support the rigid stem at its real landing position. Thin boughs
    // compress against the terrain instead of propping the trunk in midair.
    for(const leaf of leafMeshes)leaf.lastTransform=null;
    const dx=radius*2.15+.22;
    const support=angle=>{
      let base=Infinity,tip=Infinity;
      const c=Math.cos(angle),s=Math.sin(angle);
      for(const v of samples){
        const x=v.x-pivot.x,y=v.y-pivot.y;
        const clearance=pivot.y+y*c-x*s-ground(pivot.x+x*c+y*s+dx,v.z);
        if(v.y<1.25)base=Math.min(base,clearance);else tip=Math.min(tip,clearance);
      }
      return {base,tip};
    };
    let lo=.15,hi=2.5;
    for(let i=0;i<20;i++){
      const mid=(lo+hi)/2,{base,tip}=support(mid);
      if(tip>base)lo=mid;else hi=mid;
    }
    landing=(lo+hi)/2;
    const {base,tip}=support(landing);
    landShift.set(dx,.008-Math.min(base,tip),0);
  }
  // Bake local UVs after all source/action transformations, before any animation.
  root.traverse(o=>{if(o.isMesh&&o.material.map){const old=o.geometry;const g=old.index?old.toNonIndexed():old.clone();barkUV(g,true);owned.add(g);o.geometry=g;}});
  let seam,tear,retired;
  function replaceCap(mesh,geometry){
    if(owned.delete(mesh.geometry))mesh.geometry.dispose();
    owned.add(geometry);mesh.geometry=geometry;seam=null;
  }
  function beginCut(){
    if(staticOnly||tear||retired)return;
    replaceCap(lowerCap,cutEnd(seamLower,radius,false,true,ground));
    replaceCap(upperCap,cutEnd(seamUpper,radius,true,true));
    tear=tearingFibres(radius,wood);
    owned.add(tear.mesh.geometry);root.add(tear.mesh);
  }
  if(!staticOnly)for(const mesh of upper.children){
    if(mesh.name!=='wood-branch')continue;
    // Never deform a cached source, including untextured branch geometry.
    if(!owned.has(mesh.geometry)){
      mesh.geometry=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone();
      owned.add(mesh.geometry);
    }
    leafMeshes.push({mesh,positions:mesh.geometry.attributes.position.array.slice(),normals:mesh.geometry.attributes.normal.array.slice(),deformed:false});
  }
  const height=leafMeshes.reduce((max,leaf)=>{
    leaf.mesh.geometry.computeBoundingBox();
    return Math.max(max,leaf.mesh.geometry.boundingBox.max.y*leaf.mesh.scale.y);
  },CUT.join);
  solveLanding();let lastAngle=0;
  const leafPoint=new T.Vector3(),inverseRoot=new T.Matrix4(),leafToGround=new T.Matrix4(),groundToLeaf=new T.Matrix4();
  function update(t,action,reduced,showAnchors,work){
    if(retired)return;
    if(work){
      seam??=workingSeam(stump,upper,radius);
      seam(work.notch,work.saw);
    }
    const active=!staticOnly&&action==='fell';
    const progress=active?fallProgress(t):0;
    const age=Math.max(0,t-CUT.impact);
    const kick=active&&!reduced?Math.abs(Math.sin(16*age))*Math.exp(-7*age)*(1-ramp(age,.30,.49)):0;
    let angle=landing*progress-kick*.013;
    if(active&&t<CUT.fallStart&&!reduced){
      const age=work?.strikeAge??t-(t>=1.49?1.49:.55);
      if(age>=0&&age<1.1)angle+=Math.sin(age*22)*.012*Math.exp(-age*7);
    }
    const q=upper.quaternion.setFromAxisAngle(new T.Vector3(0,0,-1),angle);
    upper.position.copy(pivot).applyQuaternion(q).negate().add(pivot);
    // The butt rotates about a fixed strip until the fibres tear. It clears
    // the lip before dropping onto the sampled grade, then settles in place.
    upper.position.x+=landShift.x*ramp(progress,.285,.99);
    upper.position.y+=landShift.y*clamp((progress-.39)/.61)**1.55+.023*kick;
    lastAngle=angle;
    collar.visible=!active||(work?work.notch===0:t<.75);marks.visible=!staticOnly&&showAnchors;if(centerMark)centerMark.position.set(0,3.4,0).applyQuaternion(q).add(upper.position);
    const shake=action==='climb'&&!reduced?(Math.sin(t*12)*.035+Math.sin(t*19)*.012)*ramp(t,2.7,3.2)*(1-ramp(t,4.7,5.5)):0;
    // Boughs trail the accelerating bole, then flex down and rebound. Flex
    // increases toward the leader and the ends of sprays rather than swinging
    // the entire crown through the ground as one rigid block.
    const flex=active&&!reduced?.032*height*ramp(progress,.065,.92)*
      Math.cos(age*20)*Math.exp(-age*4.8)*(1-ramp(age,.76,1.16)):0;
    const trailX=-Math.cos(angle)*flex,trailY=Math.sin(angle)*flex;
    crown.rotation.z=shake;crown.rotation.x=shake*.4;
    root.updateMatrixWorld(true);
    // Standing and shaking foliage is rigid: retain its authored smooth normals,
    // including when baking a static tree from the same source. Only ground
    // contact deforms vertices; an unchanged pose does not upload attributes.
    const flatten=active&&progress>0;
    const removed=work?3*work.limbs:0;
    if(flatten)inverseRoot.copy(root.matrixWorld).invert();
    for(const leaf of leafMeshes){
      leaf.mesh.visible=removed<3;
      if(removed>=3||(!flatten&&!leaf.deformed))continue;
      const {mesh,positions,normals}=leaf,a=mesh.geometry.attributes.position;
      if(!flatten){
        leaf.lastTransform=null;
        a.array.set(positions);a.needsUpdate=true;
        mesh.geometry.attributes.normal.array.set(normals);mesh.geometry.attributes.normal.needsUpdate=true;
        mesh.geometry.computeBoundingSphere();leaf.deformed=false;continue;
      }
      leafToGround.multiplyMatrices(inverseRoot,mesh.matrixWorld);
      // A waiting worker or paused frame leaves the entire contact patch fixed.
      if(leaf.lastRemoval===removed&&leaf.lastFlex===flex&&leaf.lastTransform?.equals(leafToGround))continue;
      leaf.lastTransform??=new T.Matrix4();
      leaf.lastTransform.copy(leafToGround);leaf.lastRemoval=removed;leaf.lastFlex=flex;
      groundToLeaf.copy(leafToGround).invert();
      let changed=false,deformed=false;
      if(removed>0&&!leaf.patches)leaf.patches=limbSections(positions,mesh.scale.y,height);
      for(let i=0;i<a.count;i++){
        const offset=i*3;
        const peel=removed>0?clamp(removed-leaf.patches.stations[i]):0;
        leafPoint.fromArray(positions,offset);
        if(peel>0){
          const c=leaf.patches.centres,shrink=ramp(peel,.4,1);
          leafPoint.x+=(c[offset]-leafPoint.x)*shrink;
          leafPoint.y+=(c[offset+1]-leafPoint.y)*shrink;
          leafPoint.z+=(c[offset+2]-leafPoint.z)*shrink;
        }
        const bend=flex===0?0:clamp((leafPoint.y*mesh.scale.y-CUT.height)/(height-CUT.height))**2
          *ramp(leafPoint.x**2+leafPoint.z**2,0,.38);
        leafPoint.applyMatrix4(leafToGround);
        leafPoint.x+=bend*trailX;leafPoint.y+=bend*trailY;
        // Detached pads drop to either side before the ground brush takes
        // over. Intact tiers keep bending only where they touch the slope.
        if(peel>0)leafPoint.z+=.34*peel*(leafPoint.z>0?1:-1);
        const floor=ground(leafPoint.x,leafPoint.z)+.025;
        if(leafPoint.y<floor||peel>0||bend>0){
          leafPoint.y=floor+Math.max(0,leafPoint.y-floor)*(1-ramp(peel,0,.8));
          leafPoint.applyMatrix4(groundToLeaf);
        }else leafPoint.fromArray(positions,offset);
        // Compare the actual stored precision so a held landing pose neither
        // dirties the upload nor re-facets normals through rounding alone.
        const x=Math.fround(leafPoint.x),y=Math.fround(leafPoint.y),z=Math.fround(leafPoint.z);
        if(x!==positions[offset]||y!==positions[offset+1]||z!==positions[offset+2])deformed=true;
        if(x!==a.array[offset]||y!==a.array[offset+1]||z!==a.array[offset+2]){
          a.setXYZ(i,x,y,z);changed=true;
        }
      }
      if(changed){
        a.needsUpdate=true;
        if(deformed)mesh.geometry.computeVertexNormals();
        else{mesh.geometry.attributes.normal.array.set(normals);mesh.geometry.attributes.normal.needsUpdate=true;}
        mesh.geometry.computeBoundingSphere();
      }
      leaf.deformed=deformed;
    }
    tear?.pose(upper,active&&!reduced?progress:0);
  }
  function stats(){
    return {radius,staticOnly,landingAngle:landing,angle:lastAngle,landingShift:landShift.toArray(),
      join:CUT.join,cut:CUT.height,retainedVertices:retained.attributes.position.count,cutDetail:!!tear};
  }
  function leaveStump(){
    if(retired)return retired;
    upper.visible=false;
    upper.clear();crown.clear();
    root.clear();root.add(stump);
    root.userData.woodSegments=[];
    replaceCap(lowerCap,cutEnd(seamLower,radius,false,false,ground));
    workingSeam(stump,upper,radius)(1,1);
    const keep=new Set([butt.geometry,lowerCap.geometry,bark,wood]);
    for(const item of owned)if(!keep.has(item))item.dispose();
    owned.clear();tear=null;
    retired=stumpHandle(root,upper,crown,radius,pivot,keep,{...stats(),retainedVertices:0});
    return retired;
  }
  return {root,upper,crown,radius,pivot,update,beginCut,leaveStump,
    setGround(fn){groundAt=fn;solveLanding();},
    setSlope(v,z=0){slope=v;crossSlope=z;solveLanding();},stats,
    dispose(){
      if(retired)return retired.dispose();
      root.removeFromParent();for(const item of owned)item.dispose();owned.clear();
    },
  };
}
