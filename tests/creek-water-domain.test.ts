import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {WORLD} from '../src/content/world.ts';
import {riverX,riverY,buildApron} from '../src/world/horizon.js';
import {buildClosedTerrain} from '../src/world/closed-terrain.ts';
import {heightAt} from '../src/world/surface.ts';
import {createRiverWaterDomain,riverWaterEdgeKey,sampleRiverBed} from '../src/world/river-water.ts';
import {buildCreekWaterSurfaces,buildCreekSurfaceGeometry,sampleCreekWave} from '../src/scene/creek-surface.ts';

test('river components retain a dry island and exclude a disconnected low pocket and closed-volume bottom',()=>{
  const across=[-3,-2,-1,0,1,2,3,7,8,9,10,11,12],positions:number[]=[],indices:number[]=[];
  for(let row=0;row<5;row++)for(const u of across){
    const z=20+row,main=Math.abs(u)<=1,pocket=u>=9&&u<=11;
    positions.push(riverX(z)+u,row===2&&u===0?2.4:main||pocket?.7:2.8,z);
  }
  for(let row=0;row<4;row++)for(let col=0;col<across.length-1;col++){
    const a=row*across.length+col,b=a+1,c=a+across.length,d=c+1;indices.push(a,c,b,b,c,d);
  }
  // Downward underside deliberately spans both the dry island and the low pocket.
  const base=positions.length/3;positions.push(riverX(20)-4,-45,20,riverX(20)+13,-45,20,riverX(24)-4,-45,24);
  indices.push(base,base+1,base+2);
  const ground=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(positions,3)).setIndex(indices);
  const apron=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([],3));
  try{
    const domain=createRiverWaterDomain(ground,apron,20,24);
    assert.ok(domain.sample(riverX(21),21),'central running water is retained');
    assert.equal(domain.sample(riverX(22),22),null,'dry island is a real hole');
    assert.equal(domain.sample(riverX(22)+10,22),null,'a detached low pocket is not a river');
    assert.ok(domain.stats.excludedPolygons>0);
    assert.ok(domain.triangles.every(t=>t.points.every(p=>p.depth<3)),'the closed-volume underside never becomes a water bed');
  }finally{ground.dispose();apron.dispose();}
});

test('actual terrain water preserves depth, meaningful shared edges, apron continuity and resolved macro phases',t=>{
  const ground=buildClosedTerrain(),apron=buildApron(ground),groundBefore=ground.getAttribute('position').array.slice(),apronBefore=apron.getAttribute('position').array.slice();
  const water=buildCreekWaterSurfaces(ground,apron),geometries=[water.main,...water.extensions];
  try{
    t.diagnostic(JSON.stringify(water.stats));
    assert.ok(water.stats.triangles<=80000,'wider real wet domain retains a bounded surface budget');
    assert.ok(water.stats.nearPhaseMax[0]<=.330001,'the dominant near wave stays well above Nyquist');
    assert.ok(water.stats.nearPhaseMax[1]<=.450001,'the second near wave stays above Nyquist');
    assert.ok(water.stats.nearPhaseMax[2]<=.490001,'the smallest geometric near wave stays above Nyquist');
    const edges=new Map<string,{count:number;depth:number;length:number;a:{x:number;z:number};b:{x:number;z:number}}>();
    let shoreVertices=0,upstreamOutsideWorld=false,mainSeamEdges=0;
    for(const geometry of geometries){
      const p=geometry.getAttribute('position'),depth=geometry.getAttribute('streamDepth'),gradient=geometry.getAttribute('streamDepthGradient'),index=geometry.index!;
      assert.equal(depth.count,p.count);assert.equal(gradient.count,p.count);
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),z=p.getZ(i),d=depth.getX(i);
        assert.ok(d>=0&&Number.isFinite(d));
        assert.ok(Math.abs(p.getY(i)+WORLD.waterY-riverY(z))<3e-5,'the original distant river grades remain exact');
        if(z>=-150&&z< -100&&x>WORLD.maxX)upstreamOutsideWorld=true;
        if(d<1e-7){
          const wave=sampleCreekWave(x,z,.73,{depth:0,dx:gradient.getX(i),dz:gradient.getY(i)});
          assert.deepEqual(wave,{height:0,dx:0,dz:0});shoreVertices++;
        }
      }
      for(let i=0;i<index.count;i+=3){
        const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)],points=ids.map(id=>({x:p.getX(id),z:p.getZ(id)}));
        const [a,b,c]=points,area=(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
        assert.ok(area<0,'every water triangle has an upward face');
        const x=(a.x+b.x+c.x)/3,z=(a.z+b.z+c.z)/3;
        if(Math.abs(x)<89&&Math.abs(z)<89){
          const average=ids.reduce((sum,id)=>sum+depth.getX(id),0)/3;
          assert.ok(Math.abs(average-(WORLD.waterY-heightAt(x,z)))<2e-4,'interior depth matches the final support triangle');
        }
        for(let j=0;j<3;j++){
          const a=points[j],b=points[(j+1)%3],key=riverWaterEdgeKey(a,b),edge=edges.get(key);
          if(edge)edge.count++;else edges.set(key,{count:1,depth:(depth.getX(ids[j])+depth.getX(ids[(j+1)%3]))/2,length:Math.hypot(a.x-b.x,a.z-b.z),a,b});
        }
      }
    }
    for(const edge of edges.values()){
      if(edge.length<.001)continue; // Source clipping slivers shorter than .001 world units have no visible shoreline extent.
      if(edge.count===1&&edge.depth>.001)assert.ok(Math.abs(Math.abs(edge.a.z)-720)<1e-5&&Math.abs(Math.abs(edge.b.z)-720)<1e-5,'no internal wet gap or arbitrary lateral cutoff');
      if(Math.abs(Math.abs(edge.a.z)-150)<1e-5&&Math.abs(edge.a.z-edge.b.z)<1e-5&&edge.depth>.001){assert.equal(edge.count,2);mainSeamEdges++;}
    }
    assert.ok(shoreVertices>100&&mainSeamEdges>0&&upstreamOutsideWorld);
    assert.equal(water.domain.sample(riverX(50.5)+3.5,50.5),null,'the existing dry gravel bar is absent from water');
    const copy=buildCreekSurfaceGeometry(water.main);
    try{for(const name of ['position','uv','streamDepth','streamDepthGradient'])assert.deepEqual(copy.getAttribute(name).array,water.main.getAttribute(name).array);}finally{copy.dispose();}
    assert.deepEqual(ground.getAttribute('position').array,groundBefore);assert.deepEqual(apron.getAttribute('position').array,apronBefore);
  }finally{ground.dispose();apron.dispose();for(const geometry of geometries)geometry.dispose();}
});

test('CPU macro contact uses the actual affine bed plane through the shoreline fade',()=>{
  let checked=0;
  for(let z=45.137;z<59;z+=.73)for(let u=-12;u<7;u+=.37){
    const x=riverX(z)+u,bed=sampleRiverBed(x,z);
    if(bed.depth<=.015||bed.depth>=.22)continue;
    const epsilon=1e-5,wave=sampleCreekWave(x,z,.47),dx=(sampleCreekWave(x+epsilon,z,.47).height-sampleCreekWave(x-epsilon,z,.47).height)/(2*epsilon),dz=(sampleCreekWave(x,z+epsilon,.47).height-sampleCreekWave(x,z-epsilon,.47).height)/(2*epsilon);
    assert.ok(Math.abs(wave.dx-dx)<3e-6&&Math.abs(wave.dz-dz)<3e-6,'CPU slopes include the true bed-depth gradient');checked++;
  }
  assert.ok(checked>10,'actual shallow shoreline samples were exercised');
});
