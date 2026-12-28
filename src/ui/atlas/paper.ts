import {CABIN,GIANT,PATH,WORLD,WORLD_SEED,type Point} from '../../content/world.ts';
import {LANDSCAPE_ROUTES} from '../../content/landscape-routes.ts';
import {random, type Tree} from '../../world/layout.ts';
import {pathDistance} from '../../world/surface.ts';
import {sceneryRoadAt} from '../../world/ground-cover.ts';
import type {RiverWaterTriangle} from '../../world/river-water.ts';
import {clamp,valleyBounds} from './projection.ts';

export type Survey={
  surfaceAt:(x:number,z:number)=>number;
  trees:readonly Pick<Tree,'x'|'z'|'kind'|'role'|'variant'>[];
  water:readonly Pick<RiverWaterTriangle,'points'|'reach'>[];
};
type Pen=CanvasRenderingContext2D;
export const paperColor='#f6e7be';
export const maxPixels=1536;
const stamps={
  fir:[.05,.02,.90,.96],firs:[1.05,.02,.90,.96],birch:[2.04,.04,.93,.94],
  mountain:[.01,1.16,.99,.79],cedar:[1,1,1,1],rocks:[2,1.24,1,.63],
  cabin:[.01,2.08,.99,.81],sign:[1.06,2.04,.88,.87],north:[2.07,2.04,.85,.86],
};

export function stamp(ctx:Pen,art:HTMLImageElement|null,kind:keyof typeof stamps,x:number,y:number,width:number,anchor=1){
  if(!art)return;
  const [u,v,w,h]=stamps[kind],unit=art.naturalWidth/3,height=width*h/w;
  ctx.drawImage(art,u*unit,v*unit,w*unit,h*unit,x-width/2,y-anchor*height,width,height);
}

export function trace(ctx:Pen,points:readonly Point[]){
  ctx.beginPath();
  for(const p of points)ctx.lineTo(p.x,p.z);
}

/** Sample the shared triangular surface at chart resolution. Northwest light,
 * stepped washes and ink contours all come from the same small height grid. */
function tint(ctx:Pen,x0:number,z0:number,ppu:number,{surfaceAt,trees}:Survey){
  const {width,height}=ctx.canvas;
  const step=WORLD.step,pitch=ppu*step,cols=Math.ceil(width/pitch)+3,rows=Math.ceil(height/pitch)+3;
  const samples=new Float32Array(cols*rows),forest=new Float32Array(cols*rows);
  const noise=random(WORLD_SEED);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=clamp(x0+(i-1)*step,WORLD.minX,WORLD.maxX);
    const z=clamp(z0+(j-1)*step,WORLD.minZ,WORLD.maxZ);
    samples[i+j*cols]=surfaceAt(x,z);
  }
  // Smooth the ink at print scale, never the waterline or a player's coordinates.
  const heights=samples.slice();
  for(let j=1;j<rows-1;j++)for(let i=1;i<cols-1;i++){
    const a=i+cols*j;
    heights[a]=(samples[a]*4+samples[a+1]+samples[a-1]+samples[a-cols]+samples[a+cols])/8;
  }
  for(const tree of trees){
    const cx=1+(tree.x-x0)/step,cy=1+(tree.z-z0)/step;
    for(let j=Math.max(0,Math.floor(cy)-4);j<Math.min(rows,cy+5);j++)
      for(let i=Math.max(0,Math.floor(cx)-4);i<Math.min(cols,cx+5);i++){
        forest[j*cols+i]+=Math.max(0,1-((cx-i)**2+(cy-j)**2)/17)*.29;
      }
  }
  const image=ctx.createImageData(width,height),rgba=image.data;
  let k=0;
  for(let y=0;y<height;y++){
    const gy=y/pitch+1,j=Math.floor(gy),v=gy-j,line=noise()*3;
    for(let x=0;x<width;x++){
      const gx=x/pitch+1,i=Math.floor(gx),u=gx-i,a=i+j*cols,b=a+cols;
      const cross=heights[b+1]+heights[a]-heights[a+1]-heights[b];
      const dx=heights[a+1]-heights[a]+cross*v,dz=heights[b]-heights[a]+cross*u;
      const h=heights[a]+dx*u+(heights[b]-heights[a])*v;
      const cover=Math.min(1,(forest[a]*(1-u)+forest[a+1]*u)*(1-v)+(forest[b]*(1-u)+forest[b+1]*u)*v);
      const shadow=clamp((dx+dz)/step,-1,1);
      const high=clamp((h-22)/24,0,1),low=clamp((19-h)/18,0,1);
      const slope=Math.sqrt(dx*dx+dz*dz)/step,relief=Math.min(1,slope);
      const band=Math.abs(h-4*Math.round(h/4));
      const contour=h>2?clamp(1.35-band/(.068+.36*relief),0,1)/Math.max(1,slope*.66):0;
      const ink=shadow*26+relief*9+contour*43-line+(noise()-.5)*22;
      const fade=clamp(Math.min(x,y,width-x,height-y)/(ppu*12),0,1);
      const grass=cover*92+low*21+high*6;
      rgba[k++]=246-(18+grass+ink)*fade;
      rgba[k++]=231-(12+cover*38+high*24+ink)*fade;
      rgba[k++]=190-(26+cover*18+high*12+ink*.88)*fade;
      rgba[k++]=255;
    }
  }
  ctx.putImageData(image,0,0);
}

/** Borrow the scene's connected wet polygons, including dry bars and inlets.
 * A single nonzero fill avoids the white seams of separately painted triangles. */
function river(ctx:Pen,water:Survey['water']){
  const wet=new Path2D(),shore=new Path2D();
  for(const {points,reach} of water){
    if(reach!==0)continue;
    wet.moveTo(points[0].x,points[0].z);
    for(let i=0;i<3;i++){
      const a=points[i],b=points[(i+1)%3];
      wet.lineTo(b.x,b.z);
      if(a.depth+b.depth<1e-6){shore.moveTo(a.x,a.z);shore.lineTo(b.x,b.z);}
    }
    wet.closePath();
  }
  ctx.save();
  ctx.strokeStyle='#f9ecca';ctx.lineWidth=2;ctx.stroke(shore);
  ctx.fillStyle='#4a9c9e';ctx.fill(wet);
  ctx.strokeStyle='#30696e';ctx.lineWidth=.79;ctx.stroke(shore);
  ctx.clip(wet);
  ctx.strokeStyle='#b1e1cc99';ctx.lineWidth=2.5;ctx.stroke(shore);
  ctx.strokeStyle='#f8fbdeaa';ctx.lineWidth=.5;ctx.beginPath();
  const noise=random(WORLD_SEED+5);
  for(let i=0;i<2500;i++){
    const x=WORLD.minX+noise()*(WORLD.maxX-WORLD.minX),z=WORLD.minZ+noise()*(WORLD.maxZ-WORLD.minZ);
    ctx.moveTo(x,z);ctx.lineTo(x+1+noise()*3,z);
  }
  ctx.stroke();ctx.restore();
}

function roads(ctx:Pen){
  const paths=[...LANDSCAPE_ROUTES.map(road=>({points:road.points.map(([x,z])=>({x,z})),width:road.width})),
    {points:PATH,width:2.4}];
  for(const [color,ratio] of [['#8a5436',1.49],['#ffebac',.92]] as const){
    ctx.strokeStyle=color;
    for(const path of paths){
      trace(ctx,path.points);
      ctx.lineWidth=path.width*ratio;ctx.stroke();
    }
  }
}

function woodland(ctx:Pen,trees:Survey['trees'],art:HTMLImageElement|null){
  if(!art)return;
  // A stand represents a group of nearby tree slots, never an inventory of harvests.
  const used:Point[]=[];
  const stands=[...trees].sort((a,b)=>b.variant-a.variant).filter(tree=>{
    if(tree.role==='landmark'||pathDistance(tree.x,tree.z)<4.6||sceneryRoadAt(tree.x,tree.z).roadCoverage>.05)return false;
    if([CABIN,GIANT,...used].some(p=>(p.x-tree.x)**2+(p.z-tree.z)**2<88))return false;
    used.push(tree);return true;
  });
  ctx.save();ctx.globalAlpha=.88;
  for(const tree of stands.sort((a,b)=>a.z-b.z)){
    const shape=tree.kind==='broadleaf'?'birch':tree.variant>.78?'firs':'fir';
    stamp(ctx,art,shape,tree.x,tree.z,(shape==='fir'?6.4:9)+tree.variant*2.6);
  }
  ctx.restore();
}

/** One bounded, camera-independent print per mounted valley. Only the UI
 * borrows it. The weak key goes away with the owning scene on reload. */
export function printSurvey(survey:Survey,art:HTMLImageElement|null){
  const x0=Math.max(WORLD.minX,valleyBounds.minX-32),z0=Math.max(WORLD.minZ,valleyBounds.minZ-32);
  const spanX=Math.min(WORLD.maxX,valleyBounds.maxX+32)-x0;
  const spanZ=Math.min(WORLD.maxZ,valleyBounds.maxZ+32)-z0;
  const ppu=Math.min(5,maxPixels/Math.max(spanX,spanZ));
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(spanX*ppu);canvas.height=Math.round(spanZ*ppu);
  const ctx=canvas.getContext('2d')!;
  tint(ctx,x0,z0,ppu,survey);
  ctx.setTransform(ppu,0,0,ppu,-x0*ppu,-z0*ppu);
  ctx.lineCap='round';ctx.lineJoin='round';
  woodland(ctx,survey.trees,art);roads(ctx);river(ctx,survey.water);
  return {canvas,x:x0,z:z0,width:canvas.width/ppu,height:canvas.height/ppu,art};
}

export type Print=ReturnType<typeof printSurvey>;
const cache=new WeakMap<Survey,Promise<Print>>();
const ready=new WeakMap<Survey,Print>();
export const cachedPrint=(survey:Survey)=>ready.get(survey);
export function requestPrint(survey:Survey){
  let promise=cache.get(survey);
  if(!promise){
    const art=new Image();art.src='/assets/valley-atlas.webp';
    promise=art.decode().then(()=>art,()=>null).then(image=>{
      const print=printSurvey(survey,image);
      ready.set(survey,print);
      return print;
    });
    cache.set(survey,promise);
  }
  return promise;
}
