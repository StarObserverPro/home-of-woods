import test from 'node:test';
import assert from 'node:assert/strict';
import {createStandField} from '../src/scene/outer-stand-field.ts';
import {addFringeCrown,addStandGrove,addStandTree,StandMeshData} from '../src/scene/outer-stand-geometry.ts';

const ground=(x:number,z:number)=>38+.22*x-.29*z;
const field=createStandField(ground,[]);

test('both tree populations retain the same stem, leading shoot and crown span at every detail step',()=>{
  for(const add of [addStandTree,addFringeCrown]){
    for(const kind of ['pine','spruce','fir','oak','poplar'] as const){
      let count=0,total=0;
      for(let j=-8;j<=8;j++){
        const site={...field.point(9,j),kind},mesh=new StandMeshData();
        const canopy=add(mesh,site),p=mesh.positions;
        assert.ok(mesh.detailed.length>0);
        const coarse=[...new Set(mesh.shared)],fine=[...coarse,...new Set(mesh.detailed)];
        assert.equal(mesh.cheap.length,0,'a replacement crown would move the silhouette between steps');
        const levels=coarse.map(i=>p[3*i+1]-site.y);
        assert.ok(Math.min(...levels)<0&&Math.abs(Math.max(...levels)-canopy.height)<1e-6);
        for(let a=0;a<Math.PI;a+=Math.PI/8){
          const project=(i:number)=>p[i*3]*Math.cos(a)+p[i*3+2]*Math.sin(a);
          const span=(v:number[])=>Math.max(...v.map(project))-Math.min(...v.map(project));
          total+=span(coarse)/span(fine);count++;
        }
      }
      assert.ok(total/count>.86,kind+' loses too much crown width as the intermediate sprays retire');
    }
  }
});

test('each hillside crown group covers its own outline once, including the shoulders near camp',()=>{
  for(const extent of [128,245,430,910]){
    for(let i=1;i<=24;i++){
      const site={...field.point(i,11),extent},mesh=new StandMeshData();
      addStandGrove(mesh,site,site.groveRadius,ground);
      const v=mesh.positions,index=mesh.shared;
      let area=0;
      for(let k=0;k<index.length;k+=3){
        const a=index[k]*3,b=index[k+1]*3,c=index[k+2]*3;
        // Exclude the supporting stems, whose foot normals are horizontal.
        if([a,b,c].some(j=>mesh.normals[j+1]===0))continue;
        const twice=(v[b+2]-v[a+2])*(v[c]-v[a])-(v[b]-v[a])*(v[c+2]-v[a+2]);
        assert.ok(twice>0,'a folded or inverted triangle would open a hole in an overhead view');
        area+=twice*.5;
      }
      assert.ok(Math.abs(area-mesh.canopyArea)<1e-6);
    }
  }
});
