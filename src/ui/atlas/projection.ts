import {REGIONS,REGION_LINKS} from '../../content/regions.ts';
import {RIVER_KNOTS, type Point} from '../../content/world.ts';
import {riverX} from '../../world/river.ts';
import {places} from './places.ts';

export type Size={width:number;height:number};
export type Bounds={minX:number;maxX:number;minZ:number;maxZ:number};
export type View={zoom:number;center:Point};
export type Pixel={x:number;y:number};
export type Chart=ReturnType<typeof project>;
export const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));

/** Region rectangles use WORLD edges as sentinels on the river side. Intersect
 * with their own bank first. Only the knots can introduce interior extrema. */
export function surveyBounds(regions:readonly {bounds:Bounds;bank:'east'|'west'}[],marks:readonly Point[]):Bounds{
  const xs=marks.map(p=>p.x),zs=marks.map(p=>p.z);
  for(const {bounds:b,bank} of regions){
    const bends=[riverX(b.minZ),riverX(b.maxZ),...RIVER_KNOTS.filter(p=>p.z>b.minZ&&p.z<b.maxZ).map(p=>p.x)];
    xs.push(bank==='west'?b.minX:Math.max(b.minX,Math.min(...bends)),
      bank==='east'?b.maxX:Math.min(b.maxX,Math.max(...bends)));
    zs.push(b.minZ,b.maxZ);
  }
  return {minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)};
}

export const valleyBounds=surveyBounds(REGIONS,[
  ...places.flatMap(p=>p.goal?[p.goal,p.mark]:[p.mark]),
  ...REGION_LINKS.flatMap(link=>[link.fromPortal,link.toPortal]),
]);
export const overview=(b=valleyBounds):View=>({zoom:1,center:{x:(b.minX+b.maxX)/2,z:(b.minZ+b.maxZ)/2}});
export const limitZoom=(zoom:number)=>clamp(zoom,1,8);

/** CSS pixels in both directions, independent of backing store resolution. */
export function project(size:Size,view:View,b=valleyBounds){
  const {width,height}=size,zoom=limitZoom(view.zoom);
  const spanX=b.maxX-b.minX,spanZ=b.maxZ-b.minZ;
  const pad=Math.min(width,height)*.065;
  const scale=zoom*Math.min((width-2*pad)/spanX,(height-2*pad)/spanZ);
  const mid=overview(b).center;
  const rangeX=Math.max(0,spanX/2-(width/2-pad)/scale);
  const rangeZ=Math.max(0,spanZ/2-(height/2-pad)/scale);
  const center={x:clamp(view.center.x,mid.x-rangeX,mid.x+rangeX),z:clamp(view.center.z,mid.z-rangeZ,mid.z+rangeZ)};
  const x0=width/2-center.x*scale,y0=height/2-center.z*scale;
  return {width,height,scale,zoom,center,
    pixel:({x,z}:Point):Pixel=>({x:x0+x*scale,y:y0+z*scale}),
    world:({x,y}:Pixel):Point=>({x:(x-x0)/scale,z:(y-y0)/scale}),
  };
}

export function zoomAt(chart:Chart,pixel:Pixel,requested:number):View{
  const zoom=limitZoom(requested),pivot=chart.world(pixel),ratio=chart.zoom/zoom;
  return {zoom,center:{x:pivot.x+(chart.center.x-pivot.x)*ratio,z:pivot.z+(chart.center.z-pivot.z)*ratio}};
}

export const heading=(facing:number):Pixel=>({x:Math.sin(facing),y:Math.cos(facing)});
