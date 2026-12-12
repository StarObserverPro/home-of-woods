import type {StandMeshData} from './outer-stand-geometry.ts';

// Temporary, world-aligned height fields shared by every batch. Rasterize
// only permanent crown surfaces. Discretionary sprays cannot make a hollow
// flicker with the camera's detail band. These grids never reach the GPU.
type Batch=Pick<StandMeshData,'positions'|'shared'>;
function roof(pitch:number,radius:number){
  const half=Math.ceil(radius/pitch),n=2*half+1;
  const heights=new Float32Array(n*n).fill(-1e5);
  function stamp(p:number[],a:number,b:number,c:number){
    const x0=p[a]/pitch+half,z0=p[a+2]/pitch+half;
    const ux=(p[b]-p[a])/pitch,uz=(p[b+2]-p[a+2])/pitch;
    const vx=(p[c]-p[a])/pitch,vz=(p[c+2]-p[a+2])/pitch;
    const det=ux*vz-vx*uz;
    if(Math.abs(det)<1e-7)return;
    const x1=Math.max(0,Math.ceil(x0+Math.min(0,ux,vx))),x2=Math.min(n-1,Math.floor(x0+Math.max(0,ux,vx)));
    const z1=Math.max(0,Math.ceil(z0+Math.min(0,uz,vz))),z2=Math.min(n-1,Math.floor(z0+Math.max(0,uz,vz)));
    for(let z=z1;z<=z2;z++)for(let x=x1;x<=x2;x++){
      const u=((x-x0)*vz-(z-z0)*vx)/det,v=((z-z0)*ux-(x-x0)*uz)/det;
      if(u<0||v<0||u+v>1)continue;
      const i=z*n+x,h=p[a+1]+u*(p[b+1]-p[a+1])+v*(p[c+1]-p[a+1]);
      if(h>heights[i])heights[i]=h;
    }
  }
  return {stamp,heights,half,n,pitch};
}
type Roof=ReturnType<typeof roof>;
const bearings=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)]);
const quant=(v:number)=>Math.round(Math.min(1,v)*31);
const directions=[[-.6,-.32],[.45,.65]].map(([x,z])=>[x/Math.hypot(x,z),z/Math.hypot(x,z)]);

// Highest elevation sine in the sampled direction. Allow a little light
// through isolated tips and taper a distant blocker instead of a hard cut.
function horizon(r:Roof,x:number,y:number,z:number,dx:number,dz:number){
  const {n,heights,pitch}=r;
  let slope=0;
  for(let k=0,d=1.55;k<6;k++,d*=1.77){
    const u=Math.round(x+d*dx),v=Math.round(z+d*dz);
    if(u<0||v<0||u>=n||v>=n)continue;
    const rise=heights[v*n+u]-y;
    if(rise>0)slope=Math.max(slope,rise/(pitch*(d+.66))*(1-.012*d));
  }
  return slope/Math.sqrt(1+slope*slope);
}
function sun(r:Roof,x:number,y:number,z:number,dx:number,dz:number){
  const center=horizon(r,x,y,z,dx,dz);
  const left=horizon(r,x,y,z,dx-.18*dz,dz+.18*dx);
  const right=horizon(r,x,y,z,dx+.18*dz,dz-.18*dx);
  return .50*center+.25*(left+right);
}
function sample(r:Roof,px:number,py:number,pz:number,out:number[]){
  const x=px/r.pitch+r.half,z=pz/r.pitch+r.half,y=py+.24*r.pitch;
  let blocked=0;
  for(let k=0;k<8;k++){
    const axis=bearings[k],h=horizon(r,x,y,z,axis[0],axis[1]);
    blocked+=h*h;
  }
  out[0]=blocked/8;
  for(let k=0;k<2;k++){
    const axis=directions[k];
    out[k+1]=sun(r,x,y,z,axis[0],axis[1]);
  }
}

export function* standHorizonSteps(batches:readonly Batch[],small=false):Generator<void,Uint16Array>{
  const near=roof(1,small?330:528),far=small?undefined:roof(4,1640);
  let length=0;
  for(const {positions:p,shared:s} of batches){
    length+=p.length/3;
    for(let j=0;j<s.length;j+=3){
      if(j%1536===0)yield;
      near.stamp(p,3*s[j],3*s[j+1],3*s[j+2]);
      far?.stamp(p,3*s[j],3*s[j+1],3*s[j+2]);
    }
  }
  const words=new Uint16Array(length),a=[0,0,0],b=[0,0,0];
  let cursor=0;
  for(const {positions:p} of batches)for(let i=0;i<p.length;i+=3){
    if(i%1536===0)yield;
    const x=p[i],y=p[i+1],z=p[i+2];
    const blend=far?Math.min(1,Math.max(0,(Math.max(Math.abs(x),Math.abs(z))-400)/90)):0;
    if(blend<1)sample(near,x,y,z,a);
    if(blend>0&&far)sample(far,x,y,z,b);
    // One 16-bit vertex attribute. Interpolate the three unpacked angles,
    // never the packed word. Bit 15 is reserved and must be zero.
    let word=0;
    for(let channel=0;channel<3;channel++)
      word|=quant(a[channel]*(1-blend)+b[channel]*blend)<<(channel*5);
    words[cursor++]=word;
  }
  return words;
}

export function bakeStandHorizon(batches:readonly Batch[]){
  const steps=standHorizonSteps(batches);
  for(;;){
    const result=steps.next();
    if(result.done)return result.value;
  }
}
