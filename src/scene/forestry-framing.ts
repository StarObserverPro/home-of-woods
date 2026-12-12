import {Vector3} from 'three';
import {CAMERA_TREE_REVEAL} from '../content/camera.ts';
import {FORESTRY,FORESTRY_TIMING} from '../content/forestry.ts';
import type {Point} from '../content/world.ts';
import type {FellingPreview} from '../domain/forestry.ts';
import type {Tree,Collider} from '../world/layout.ts';
import type {TravelAccess} from '../world/regions.ts';
import {heightAt} from '../world/surface.ts';
import {campTreeDimensions} from '../world/tree-dimensions.ts';
import {fellingReach,treeBands} from '../world/felling-sweep.ts';
import {fellingFootwork,onStem,workStands} from '../world/felling-footwork.ts';
import {clearCameraDistance} from './camera-clearance.ts';

type Shot='cut'|'fall'|'sort'|'piles';
const onGround=(point:Point,lift=0)=>new Vector3(point.x,heightAt(point.x,point.z)+lift,point.z);
const body=(p:Point)=>[onGround(p),onGround(p,2.52)];
const fovScale=.5/Math.tan(Math.PI/9); // Matches the outdoor 40 degree field of view.

/** A single fixed composition for both standing tools. Pull back while the
 * worker retreats, hold through impact, then come closer during the walk. */
export function forestryShot(elapsed:number|null):Shot {
  if(elapsed===null)return 'piles';
  if(elapsed<FORESTRY_TIMING.retreat.start)return 'cut';
  return elapsed<FORESTRY_TIMING.limbWalk.start?'fall':'sort';
}

export function forestryShotAge(elapsed:number){
  const shot=forestryShot(elapsed);
  return elapsed-(shot==='fall'?FORESTRY_TIMING.retreat.start:shot==='sort'?FORESTRY_TIMING.limbWalk.start:0);
}

/** A line-of-sight proxy, separate from player colliders. Scenic trees can
 * block a shot without blocking a walk. Use the same vertical sections as
 * the falling crown test, here at absolute world elevations. */
function nearby(tree:Tree,trees:readonly Tree[],blockers:Collider[]){
  const obstacles=[] as Array<{x:number;z:number;lo:number;hi:number;radius:number;tree?:boolean}>;
  const ids=new Set<string>();
  const inRange=(p:Point)=>Math.abs(tree.x-p.x)<34&&Math.abs(tree.z-p.z)<34;
  for(const t of trees){
    if(!inRange(t))continue;
    ids.add(t.id);
    if(t!==tree&&t.id!==tree.id)for(const band of treeBands(t,0))obstacles.push({x:t.x,z:t.z,tree:true,...band});
  }
  for(const p of blockers){
    if(ids.has(p.id)||!inRange(p))continue;
    const radius='radius'in p?p.radius:Math.hypot(p.halfX,p.halfZ);
    const lo=heightAt(p.x,p.z);
    const lift=p.id==='cabin'?9:p.id==='tent'?5:p.id.startsWith('rock-')?radius*1.4:2.5;
    obstacles.push({x:p.x,z:p.z,radius,lo,hi:lo+lift});
  }
  return obstacles;
}
function obscured(eye:Vector3,p:Vector3,obstacles:ReturnType<typeof nearby>){
  const dx=eye.x-p.x,dz=eye.z-p.z,dy=eye.y-p.y;
  const inv=1/(dx*dx+dz*dz);
  const near=1-CAMERA_TREE_REVEAL.nearClear/eye.distanceTo(p);
  for(const o of obstacles){
    const x=o.x-p.x,z=o.z-p.z;
    const u=(x*dx+z*dz)*inv;
    const r=o.radius+.1;
    const gap=r*r-((x-u*dx)**2+(z-u*dz)**2);
    if(gap<0)continue;
    const margin=Math.sqrt(gap*inv);
    const start=Math.max(0,u-margin),end=Math.min(o.tree?near:1,u+margin);
    if(end<start)continue;
    const a=p.y+dy*start,b=p.y+dy*end;
    if(Math.min(a,b)<o.hi&&Math.max(a,b)>o.lo)return true;
  }
  // A camera boom may clear the ridge while the foot of the tree is hidden.
  if(dy*dy*inv<1||dy<0){
    for(let i=1;i<12;i++){
      const t=i/12;
      if(p.y+dy*t<heightAt(p.x+dx*t,p.z+dz*t))return true;
    }
  }
  return false;
}

/** Fit the arc, not just the standing and horizontal endpoints. The tip
 * reaches its highest screen position partway through some downhill falls. */
function fallingBounds(tree:Tree,dir:Point,reach:number){
  const width=(tree.woodland?campTreeDimensions(tree.woodland).crown:2)*tree.scale*1.08;
  const hinge=.88*tree.scale,base=heightAt(tree.x,tree.z);
  const result=[onGround(tree)];
  for(let i=0;i<=8;i++){
    const angle=1.72*i/8,s=Math.sin(angle),c=Math.cos(angle);
    for(const fraction of [.42,.76,1]){
      const along=(reach*fraction-hinge)*s;
      const r=width*(tree.kind==='pine'?1-Math.max(0,fraction-.38)*1.1:1);
      const y=base+hinge+(reach*fraction-hinge)*c;
      for(const [a,b] of [[-1,0],[1,0],[0,1],[0,-1]]){
        const p=onStem(tree,dir,along+a*r*c,b*r);
        result.push(new Vector3(p.x,Math.max(heightAt(p.x,p.z),y-a*r*s),p.z));
      }
    }
  }
  result.push(onGround(onStem(tree,dir,reach),.1));
  return result;
}

type View={yaw:number;elevation:number;distance:number;target:Vector3;blocked:number};
type Candidate=View&{score:number};

/** Choose bearings together. The fall generally needs the longest clear line of
 * sight. Let it lead, and keep both close views near that same bearing. */
function angles(target:Vector3,distance:number,lateral:number,side:number,preferred:number,elevation:number,
  probes:Vector3[],obstacles:ReturnType<typeof nearby>,kind:Shot|'survey'){
  const eye=new Vector3(),views:Candidate[]=[];
  const wide=kind==='fall',steps=kind==='survey'?17:wide?7:6;
  const lifts=wide?[0,.08,.31,.48,-.23,.65,.83]:
    kind==='survey'?[0,.15,.31,.48,-.15,-.27]:
    kind==='sort'?[0,.15,.31,.48,-.27,-.51]:[0,.15,.31];
  const scales=wide||kind==='survey'?[1,.8,.63]:[1,.8];
  for(let i=-steps;i<=steps;i++){
    // Looking exactly along or across the stem hides one worker behind it.
    if(kind==='cut'&&Math.abs(i)<3)continue;
    const angle=wide&&Math.abs(i)===7?Math.sign(i)*1.38:i*.18,yaw=lateral+side*angle;
    let view:Candidate|undefined;
    for(const lift of lifts){
      const pitch=elevation+lift;
      if(pitch>1.2||pitch<.085)continue;
      for(const scale of scales){
        const d=distance*scale;
        eye.setFromSphericalCoords(d,Math.PI/2-pitch,yaw).add(target);
        if(clearCameraDistance(target,eye,heightAt)<d-.01)continue;
        let blocked=0;
        for(const p of probes){
          if(obscured(eye,p,obstacles))blocked++;
          if(view&&blocked>view.blocked)break;
        }
        const score=Math.abs(angle-preferred)*.65+Math.abs(lift)*1.5+(1-scale)+blocked*12;
        if(!view||score<view.score)view={yaw,elevation:pitch,distance:d,target,blocked,score};
        if(!blocked)break;
      }
      if(view&&!view.blocked)break;
    }
    if(view)views.push(view);
  }
  // Always produce a shot, even if a future map edit encloses the clearing.
  if(!views.length)views.push({yaw:lateral,elevation:1.15,distance,target,blocked:probes.length,score:100});
  return views;
}

function join(cuts:Candidate[],panoramas:Candidate[],sorting:Candidate[]){
  const cost=(p:Candidate,yaw:number)=>p.score+(p.yaw-yaw)**2*2.5;
  const nearest=(views:Candidate[],yaw:number)=>views.reduce((a,b)=>cost(a,yaw)<cost(b,yaw)?a:b);
  let best=Infinity,cut=cuts[0],wide=panoramas[0],sort=sorting[0];
  for(const view of panoramas){
    const start=nearest(cuts,view.yaw),end=nearest(sorting,view.yaw);
    const score=view.score+cost(start,view.yaw)+cost(end,view.yaw);
    if(score<best){best=score;wide=view;cut=start;sort=end;}
  }
  return {cut,wide,sort,score:best};
}

function fit(view:View,points:Vector3[],w:number,h:number,shot:Shot|'survey'){
  const {yaw,elevation,distance,target}=view;
  const sx=Math.sin(yaw),sz=Math.cos(yaw);
  const sin=Math.sin(elevation),cos=Math.cos(elevation);
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const p of points){
    const dx=p.x-target.x,dz=p.z-target.z,dy=p.y-target.y;
    const side=dx*sx+dz*sz;
    const scale=h*fovScale/(distance-side*cos-dy*sin);
    const u=(dx*sz-dz*sx)*scale,v=(side*sin-dy*cos)*scale;
    left=Math.min(left,u);right=Math.max(right,u);
    top=Math.min(top,v);bottom=Math.max(bottom,v);
  }
  // The action strip is below the scene on a phone, left on a short screen.
  // The completion card is against the opposite (upper right) edge.
  const portrait=w<h,finished=shot==='piles'||shot==='survey',short=!portrait&&h<=520;
  const x0=!finished&&short?Math.min(.54,300/w):.08;
  const y0=portrait&&finished?Math.min(.68,(w<350?435:412)/h):portrait?Math.min(.22,160/h):Math.max(.105,Math.min(.2,68/h));
  const x1=portrait?.92:finished?Math.max(.22,1-438/w):.93;
  const y1=portrait?(finished?.91:Math.min(.74,1-248/h)):short?.795:finished?.88:Math.min(.84,1-180/h);
  const zoom=(shot==='fall'?.96:1)*Math.min(w*(x1-x0)/(right-left),h*Math.max(.15,y1-y0)/(bottom-top));
  return {...view,zoom,
    offsetX:((1-x0-x1)*w+(left+right)*zoom)/2,
    offsetY:((1-y0-y1)*h+(top+bottom)*zoom)/2};
}

export function forestryFrames(tree:Tree,dir:Point,stand:Point,trees:readonly Tree[],blockers:Collider[],access:TravelAccess,w:number,h:number,workSide?:number){
  const plan=workSide?workStands(tree,dir,stand,workSide):fellingFootwork(tree,dir,stand,blockers,access)??workStands(tree,dir,stand,1);
  const {side,start,notch,saw,retreat,limb,buck,gather,targets,routes}=plan;
  const obstacles=nearby(tree,trees,blockers),reach=fellingReach(tree);
  const axis=Math.atan2(dir.x,dir.z);
  const cutProbes=[onGround(tree,.14),onGround(notch,1.4),onGround(saw,1.2),onGround(tree,.88*tree.scale),onGround(notch,.25),onGround(saw,.25)];
  const wideProbes=[onGround(retreat,.14),onGround(tree,.14),onGround(tree,reach*.85),
    onGround(onStem(tree,dir,reach*.55),1),onGround(onStem(tree,dir,reach*.9),1.6)];
  const piles=Object.values(FORESTRY.pileOffsets).map(d=>onGround(onStem(tree,dir,d),.16));
  const log=piles[0];
  const stack=[...piles,log.clone().add(new Vector3(-1.3,.3,0)),log.clone().add(new Vector3(1.3,.3,0))];
  const sortProbes=[...piles,onGround(limb,1.2),onGround(buck,1.25),onGround(gather,1.2),onGround(start,1.3)];
  function sequence(sign:number){
    const lateral=axis+sign*Math.PI/2;
    return join(
      angles(onGround(tree,1.5),8.5,lateral,sign,.63,.235,cutProbes,obstacles,'cut'),
      angles(onGround(onStem(tree,dir,reach*.37),reach*.4),reach*1.45+3,
        lateral,sign,w<h?.58:.19,.32,wideProbes,obstacles,'fall'),
      angles(onGround(onStem(tree,dir,2.7),1.5),11.5,
        lateral,sign,w<h?.85:.28,w<h?.77:.53,sortProbes,obstacles,'sort'),
    );
  }
  let shots=sequence(side);
  if(shots.score>4){
    const reverse=sequence(-side);
    if(reverse.score+.65<shots.score)shots=reverse;
  }
  const {cut,wide,sort}=shots;
  const cutBounds=routes.approach.concat(routes.circle).flatMap(body);
  // Include the axe at full wind-up and the bow on its push stroke, not
  // only contact. The stock and the felled bole run on different axes.
  const sortBounds=[...stack,...[...routes.return,limb,buck].flatMap(body)];
  const across=new Vector3(-dir.z,0,dir.x),along=new Vector3(dir.x,0,dir.z);
  for(const sign of [-1,1]){
    cutBounds.push(onGround(notch,1.5).addScaledVector(across,sign*1.12));
    cutBounds.push(onGround(targets.saw,1.2).addScaledVector(across,sign*.94).addScaledVector(along,-.82));
    sortBounds.push(onGround(limb,1.5).addScaledVector(along,sign*1.33));
  }
  cutBounds.push(onGround(notch,2.85),onGround(targets.notch,.2));
  return {
    cut:fit(cut,cutBounds,w,h,'cut'),
    fall:fit(wide,[...fallingBounds(tree,dir,reach),...body(saw),...body(retreat)],w,h,'fall'),
    sort:fit(sort,sortBounds,w,h,'sort'),
    piles:fit(sort,[...stack,...body(start)],w,h,'piles'),
  };
}

/** A nearby, stationary selection can borrow an overhead view. Keep the
 * previous bearing between alternatives so changing direction is legible. */
export function createFellingSurvey(trees:readonly Tree[],getBlockers:()=>Collider[]){
  let current:{tree:Tree;plan:FellingPreview;key:string}|undefined;
  let cached:{tree:Tree;key:string;view:ReturnType<typeof fit>}|undefined;
  return {
    select(tree:Tree|null|undefined,plan:FellingPreview|null|undefined){
      if(!tree||!plan){current=undefined;cached=undefined;return;}
      const key=[tree.id,plan.direction.x,plan.direction.z,plan.retreat.x,plan.retreat.z].join('/');
      current={tree,plan,key};
    },
    nearbySelection(id:string|null|undefined,player:Point&{moving:boolean},walking:boolean){
      if(!current||current.tree.id!==id||player.moving||walking)return;
      const {stand}=current.plan;
      if(Math.hypot(player.x-stand.x,player.z-stand.z)<=3.4)return current;
    },
    frame(selection:NonNullable<typeof current>,player:Point,w:number,h:number){
      const key=[selection.key,player.x,player.z,w,h].join('/');
      if(cached?.key===key)return cached.view;
      const {tree,plan:{direction:dir,reach,retreat}}=selection;
      const target=onGround(onStem(tree,dir,reach*.27),1.5);
      const side=(retreat.z-tree.z)*dir.x-(retreat.x-tree.x)*dir.z;
      const yaw=cached?.tree===tree?cached.view.yaw:Math.atan2(dir.x,dir.z)+Math.sign(side)*2.12;
      const obstacles=nearby(tree,trees,getBlockers());
      for(const band of treeBands(tree,0))obstacles.push({x:tree.x,z:tree.z,tree:true,...band});
      // Tree reveal already opens a window over the stationary character.
      // Prioritize the much smaller boots and arrowhead outside that window.
      const marks=[onGround(retreat,.06)];
      for(const d of [1,reach*.4,reach*.72,reach])marks.push(onGround(onStem(tree,dir,d),.06));
      const views=angles(target,reach+5,yaw,1,0,.64,marks,obstacles,'survey');
      const view=views.reduce((a,b)=>a.score<=b.score?a:b);
      const bounds=[...marks,...body(player),...body(tree)];
      for(const sign of [-1,1]){
        bounds.push(onGround(onStem(tree,dir,reach-1.2,sign*.72)));
        for(const z of [-.44,.44])bounds.push(onGround({x:retreat.x+sign*.44,z:retreat.z+z},.06));
      }
      cached={tree,key,view:fit(view,bounds,w,h,'survey')};
      return cached.view;
    },
  };
}

/** One short-lived plan per current felling. No scene traversal during work,
 * and no panning in response to the animated actor or an individual stroke. */
export function createForestryCamera(trees:readonly Tree[],getBlockers:()=>Collider[]){
  let cached:{id:string;w:number;h:number;views:ReturnType<typeof forestryFrames>}|undefined;
  return (id:string,tree:Tree,dir:Point,stand:Point,access:TravelAccess,w:number,h:number,shot:Shot,side?:number)=>{
    if(!cached||cached.id!==id||cached.w!==w||cached.h!==h)
      cached={id,w,h,views:forestryFrames(tree,dir,stand,trees,getBlockers(),access,w,h,side)};
    return cached.views[shot];
  };
}
