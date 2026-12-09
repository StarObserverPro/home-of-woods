import type * as THREE from 'three';

type Channel='color'|'mirror'|'treeWoodShadow'|'otherShadow'|'other';
type Counts={calls:number;triangles:number;submitMs:number};
const channels=():Record<Channel,Counts>=>({
  color:{calls:0,triangles:0,submitMs:0},mirror:{calls:0,triangles:0,submitMs:0},
  treeWoodShadow:{calls:0,triangles:0,submitMs:0},otherShadow:{calls:0,triangles:0,submitMs:0},
  other:{calls:0,triangles:0,submitMs:0},
});
/** DEV-only accounting at actual renderer submission, not planned scene membership.
 * CPU submission times include synchronous driver stalls, not GPU execution time.
 * A tree wood prefix is identified only in its actual shadow-camera draw.
 */
export function createFrameChannelAudit(renderer:THREE.WebGLRenderer,main:THREE.Camera,shadow:THREE.Camera,mirror:THREE.WebGLRenderTarget,now=()=>performance.now()){
  const original=renderer.renderBufferDirect;
  let active=false,counts=channels(),update:Record<string,number>={},pending:Record<string,number>|null=null;
  let markAt=0,drawAt=0,frame=0;
  const snapshot=()=>{
    const totals={calls:renderer.info.render.calls,triangles:renderer.info.render.triangles};
    const sum=Object.values(counts).reduce((a,b)=>({calls:a.calls+b.calls,triangles:a.triangles+b.triangles}),{calls:0,triangles:0});
    return {frame,channels:counts,updateMs:pending,drawWallMs:now()-drawAt,totals,
      residual:{calls:totals.calls-sum.calls,triangles:totals.triangles-sum.triangles}};
  };
  let last:ReturnType<typeof snapshot>|null=null;
  const wrapped:typeof original=function(this:THREE.WebGLRenderer,...args){
    if(!active)return original.apply(this,args);
    const [camera,,geometry]=args;
    const channel:Channel=camera===shadow
      ?(Number.isInteger(geometry.userData.treeSolidShadowVertexCount)&&geometry.hasAttribute('shadowSolidWeight')?'treeWoodShadow':'otherShadow')
      :renderer.getRenderTarget()===mirror?'mirror':camera===main?'color':'other';
    const beforeCalls=renderer.info.render.calls,beforeTriangles=renderer.info.render.triangles,t=now();
    original.apply(this,args);
    const c=counts[channel];
    c.calls+=renderer.info.render.calls-beforeCalls;c.triangles+=renderer.info.render.triangles-beforeTriangles;c.submitMs+=now()-t;
  };
  renderer.renderBufferDirect=wrapped;
  return {
    beginUpdate(){update={};markAt=now();},
    mark(name:string){const t=now();update[name]=(update[name]??0)+t-markAt;markAt=t;},
    endUpdate(draw:boolean){pending=draw?update:null;},
    beginDraw(){counts=channels();drawAt=now();active=true;},
    endDraw(){active=false;frame++;last=snapshot();pending=null;},
    stats:()=>last,
    dispose(){active=false;pending=null;if(renderer.renderBufferDirect===wrapped)renderer.renderBufferDirect=original;},
  };
}
