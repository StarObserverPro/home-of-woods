import * as THREE from 'three';
import type {Point} from '../content/world.ts';
import type {Resources} from './resources.ts';

export type NavigationCue = {
  status:'reachable'|'blocked'|'arrived';
  requested:Point;
  route?:readonly Point[];
};
type Surface = (x:number,z:number)=>number;
type Update = {
  player:Point;
  route:readonly Point[];
  preview?:NavigationCue|null;
  notice?:NavigationCue|null;
  heightAt:Surface;
  /** Only refusal marks may sit on a visible water surface above the terrain. */
  blockedHeightAt?:Surface;
  /** Two authored sizes; the camera owner supplies a stable tier, not per-frame scaling. */
  distanceTier?:'near'|'overview';
};

const MAX_MARKS=384, VERTICES_PER_MARK=12, MARKER_VERTICES=768;
const ACTIVE=new THREE.Color('#f4d99a'), PREVIEW=new THREE.Color('#b9d6ac');
const BLOCKED=new THREE.Color('#e9a294'), ARRIVED=new THREE.Color('#d5e6b0');
const UNDERLAY=new THREE.Color('#493e31');
const samePoint=(a:Point,b:Point)=>Math.abs(a.x-b.x)<1e-5&&Math.abs(a.z-b.z)<1e-5;
const sameRoute=(a:readonly Point[],b:readonly Point[])=>a.length===b.length&&a.every((p,i)=>samePoint(p,b[i]));

/** Ground cues share the renderer and Resources owner; they never own time or input. */
export function createNavigationFeedback(resources:Resources) {
  const group=new THREE.Group();group.name='navigation-ground-feedback';
  const material=(opacity:number)=>resources.own(new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,opacity,depthTest:true,depthWrite:false,
    toneMapped:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  }));
  const activeMaterial=material(.94),previewMaterial=material(.78),noticeMaterial=material(.98);
  function buffer(name:string,capacity:number,mat:THREE.MeshBasicMaterial) {
    const positions=new Float32Array(capacity*3),colors=new Float32Array(capacity*3);
    const geometry=resources.own(new THREE.BufferGeometry());
    geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0,0);
    const mesh=new THREE.Mesh(geometry,mat);mesh.name=name;mesh.visible=false;mesh.renderOrder=4;
    mesh.raycast=()=>{};group.add(mesh);
    let count=0;
    return {mesh,geometry,positions,colors,get count(){return count;},
      reset(){count=0;},
      vertex(x:number,z:number,color:THREE.Color,surface:Surface,lift=.045) {
        if(count>=capacity)return;
        const i=count++*3;
        positions[i]=x;positions[i+1]=surface(x,z)+lift;positions[i+2]=z;
        colors[i]=color.r;colors[i+1]=color.g;colors[i+2]=color.b;
      },
      finish() {
        geometry.setDrawRange(0,count);mesh.visible=count>0;
        geometry.attributes.position.needsUpdate=true;geometry.attributes.color.needsUpdate=true;
        // Unused preallocated vertices are zero. Include them only in culling bounds.
        geometry.computeBoundingSphere();
      },
      hide(){mesh.visible=false;geometry.setDrawRange(0,0);},
    };
  }
  type Buffer=ReturnType<typeof buffer>;
  const active=buffer('navigation-active-route',MAX_MARKS*VERTICES_PER_MARK,activeMaterial);
  const preview=buffer('navigation-preview-route',MAX_MARKS*VERTICES_PER_MARK,previewMaterial);
  const activeMarker=buffer('navigation-active-destination',MARKER_VERTICES,activeMaterial);
  const previewMarker=buffer('navigation-preview-destination',MARKER_VERTICES,previewMaterial);
  const noticeMarker=buffer('navigation-command-result',MARKER_VERTICES,noticeMaterial);
  type PathCache={points:Point[];route:Point[];cumulative:number[];marks:number[];total:number};
  let activeCache:PathCache|null=null,previewCache:PathCache|null=null;
  let activeTarget:Point|null=null,previewCue:NavigationCue|null=null,noticeCue:NavigationCue|null=null;
  let routeSegmentCount=0;
  let distanceTier:'near'|'overview'='near',arrowScale=1,markerScale=1;
  const rebuilds={active:0,preview:0,markers:0};

  function arrow(out:Buffer,point:Point,dx:number,dz:number,color:THREE.Color,surface:Surface) {
    // Broad notched arrows retain direction and contrast on soil, grass and a slope.
    for(const layer of [0,1]) {
      const size=(layer===0?1.22:1)*arrowScale,lift=layer===0?.033:.045,tint=layer===0?UNDERLAY:color;
      const local=[[-.13,-.19],[0,.25],[.13,-.19],[0,-.065]];
      for(const index of [0,1,3,1,2,3]) {
        const [side,forward]=local[index];
        out.vertex(point.x+(dx*forward+dz*side)*size,point.z+(dz*forward-dx*side)*size,tint,surface,lift);
      }
    }
  }

  function buildPath(out:Buffer,from:Point,route:readonly Point[],color:THREE.Color,surface:Surface):PathCache {
    const points=[{...from},...route.map(p=>({...p}))],cumulative=[0],marks:number[]=[];
    for(let i=1;i<points.length;i++)cumulative.push(cumulative[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z));
    const total=cumulative[cumulative.length-1],spacing=Math.max(.92*arrowScale,total/MAX_MARKS);
    out.reset();let segment=1;
    for(let distance=spacing*.5;distance<total-.62*markerScale&&marks.length<MAX_MARKS;distance+=spacing) {
      while(segment<points.length-1&&cumulative[segment]<distance)segment++;
      const a=points[segment-1],b=points[segment],length=cumulative[segment]-cumulative[segment-1];
      if(length<1e-6)continue;
      const along=distance-cumulative[segment-1];
      // Leave a little air at sharp corners instead of drawing through their inside edge.
      if(along<.28*arrowScale||length-along<.28*arrowScale)continue;
      const dx=(b.x-a.x)/length,dz=(b.z-a.z)/length;
      arrow(out,{x:a.x+dx*along,z:a.z+dz*along},dx,dz,color,surface);marks.push(distance);
    }
    out.finish();
    return {points,route:route.map(p=>({...p})),cumulative,marks,total};
  }

  function activeProgress(player:Point,route:readonly Point[],cache:PathCache):number|null {
    const skipped=cache.route.length-route.length;
    if(skipped<0||!route.every((p,i)=>samePoint(p,cache.route[skipped+i])))return null;
    const a=cache.points[skipped],b=cache.points[skipped+1];
    if(!b)return null;
    const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
    if(length<1e-6)return samePoint(player,a)?cache.cumulative[skipped]:null;
    const along=((player.x-a.x)*dx+(player.z-a.z)*dz)/length;
    const lateral=Math.abs((player.x-a.x)*dz-(player.z-a.z)*dx)/length;
    if(lateral>.2||along<-.2||along>length+.2)return null;
    return cache.cumulative[skipped]+Math.max(0,Math.min(length,along));
  }

  function bar(out:Buffer,a:Point,b:Point,width:number,color:THREE.Color,surface:Surface,lift:number) {
    const length=Math.hypot(b.x-a.x,b.z-a.z),nx=(b.z-a.z)/length*width/2,nz=-(b.x-a.x)/length*width/2;
    const corners=[{x:a.x+nx,z:a.z+nz},{x:b.x+nx,z:b.z+nz},{x:b.x-nx,z:b.z-nz},{x:a.x-nx,z:a.z-nz}];
    for(const index of [0,1,2,0,2,3])out.vertex(corners[index].x,corners[index].z,color,surface,lift);
  }

  function buildMarker(out:Buffer,cue:NavigationCue,color:THREE.Color,surface:Surface) {
    out.reset();const point=cue.requested;
    const localPoint=(x:number,z:number):Point=>({x:point.x+x*markerScale,z:point.z+z*markerScale});
    for(const layer of [0,1]) {
      const tint=layer===0?UNDERLAY:color,lift=layer===0?.034:.048;
      if(cue.status==='blocked') {
        for(const sign of [-1,1])bar(out,localPoint(-.43,-.43*sign),localPoint(.43,.43*sign),(layer===0?.25:.17)*markerScale,tint,surface,lift);
      }else{
        const outer=cue.status==='arrived'?.75:.62,inner=outer-.15;
        const radii=layer===0?[inner-.035,outer+.035]:[inner,outer];
        for(let i=0;i<40;i++) {
          const a=i*Math.PI*2/40,b=(i+1)*Math.PI*2/40;
          const vertices=[[a,radii[0]],[a,radii[1]],[b,radii[1]],[a,radii[0]],[b,radii[1]],[b,radii[0]]];
          for(const [angle,radius] of vertices)out.vertex(point.x+Math.cos(angle)*radius*markerScale,point.z+Math.sin(angle)*radius*markerScale,tint,surface,lift);
        }
        if(cue.status==='arrived') {
          bar(out,localPoint(-.25,0),localPoint(-.05,.2),(layer===0?.2:.13)*markerScale,tint,surface,lift);
          bar(out,localPoint(-.05,.2),localPoint(.3,-.24),(layer===0?.2:.13)*markerScale,tint,surface,lift);
        }
      }
    }
    out.finish();rebuilds.markers++;
  }
  const equalCue=(a:NavigationCue|null,b:NavigationCue|null)=>a===b||!!a&&!!b&&a.status===b.status&&samePoint(a.requested,b.requested)&&sameRoute(a.route??[],b.route??[]);
  const copyCue=(cue:NavigationCue):NavigationCue=>({...cue,requested:{...cue.requested},route:cue.route?.map(p=>({...p}))});

  function clear() {
    for(const out of [active,preview,activeMarker,previewMarker,noticeMarker])out.hide();
    activeCache=previewCache=null;activeTarget=null;previewCue=noticeCue=null;routeSegmentCount=0;
  }

  return {group,clear,
    update({player,route,preview:nextPreview=null,notice:nextNotice=null,heightAt,blockedHeightAt=heightAt,distanceTier:nextTier='near'}:Update) {
      if(resources.disposed){clear();return;}
      if(nextTier!==distanceTier) {
        clear();distanceTier=nextTier;
        arrowScale=distanceTier==='overview'?1.9:1;markerScale=distanceTier==='overview'?1.35:1;
      }
      routeSegmentCount=route.length;
      if(route.length) {
        let progress=activeCache?activeProgress(player,route,activeCache):null;
        if(progress===null) {
          activeCache=buildPath(active,player,route,ACTIVE,heightAt);rebuilds.active++;progress=0;
        }
        const cache=activeCache!;
        let first=0;while(first<cache.marks.length&&cache.marks[first]<progress+.2)first++;
        active.geometry.setDrawRange(first*VERTICES_PER_MARK,(cache.marks.length-first)*VERTICES_PER_MARK);
        active.mesh.visible=first<cache.marks.length;
        const target=route[route.length-1];
        if(!activeTarget||!samePoint(activeTarget,target)) {
          buildMarker(activeMarker,{status:'reachable',requested:target},ACTIVE,heightAt);activeTarget={...target};
        }
        activeMarker.mesh.visible=true;
      }else{active.hide();activeMarker.hide();activeCache=null;activeTarget=null;}

      if(nextPreview) {
        const moved=previewCache&&Math.hypot(player.x-previewCache.points[0].x,player.z-previewCache.points[0].z)>.35;
        if(!equalCue(previewCue,nextPreview)||moved) {
          const color=nextPreview.status==='blocked'?BLOCKED:PREVIEW;
          if(nextPreview.status==='reachable'&&nextPreview.route?.length)previewCache=buildPath(preview,player,nextPreview.route,color,heightAt);
          else{preview.hide();previewCache=null;}
          buildMarker(previewMarker,nextPreview,color,nextPreview.status==='blocked'?blockedHeightAt:heightAt);previewCue=copyCue(nextPreview);rebuilds.preview++;
        }
        previewMarker.mesh.visible=true;
      }else{preview.hide();previewMarker.hide();previewCue=null;previewCache=null;}

      if(nextNotice) {
        if(!equalCue(noticeCue,nextNotice)) {
          buildMarker(noticeMarker,nextNotice,nextNotice.status==='blocked'?BLOCKED:nextNotice.status==='arrived'?ARRIVED:ACTIVE,nextNotice.status==='blocked'?blockedHeightAt:heightAt);
          noticeCue=copyCue(nextNotice);
        }
        noticeMarker.mesh.visible=true;
      }else{noticeMarker.hide();noticeCue=null;}
    },
    stats() {return {
      distanceTier,
      routeSegmentCount,
      activeMarks:active.mesh.visible?active.geometry.drawRange.count/VERTICES_PER_MARK:0,
      previewMarks:preview.mesh.visible?preview.geometry.drawRange.count/VERTICES_PER_MARK:0,
      markers:{active:activeMarker.mesh.visible?'reachable':null,preview:previewMarker.mesh.visible?previewCue?.status??null:null,notice:noticeMarker.mesh.visible?noticeCue?.status??null:null},
      destination:activeTarget?{...activeTarget}:null,previewTarget:previewCue?{...previewCue.requested}:null,
      noticeTarget:noticeCue?{...noticeCue.requested}:null,rebuilds:{...rebuilds},maxMarksPerRoute:MAX_MARKS,
    };},
  };
}
