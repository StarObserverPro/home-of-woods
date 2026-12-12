import { FORESTRY } from '../content/forestry.ts';
import type { Point } from '../content/world.ts';
import { canWalkSegment } from '../domain/navigation.ts';
import type { Collider, Tree } from './layout.ts';
import type { TravelAccess } from './regions.ts';
import { heightAt } from './surface.ts';
import { treeTrunkRadius, volumePoints } from './tree-dimensions.ts';

/** The stem points down the fall line. Positive side is a quarter-turn from its axis. */
export function onStem(tree:Tree,dir:Point,along:number,side=0):Point {
  return {x:tree.x+dir.x*along-dir.z*side,z:tree.z+dir.z*along+dir.x*side};
}
export const endOffset=(tree:Tree)=>treeTrunkRadius(tree)*2.15+.22*tree.scale;
export function workTargets(tree:Tree,dir:Point){
  const radius=treeTrunkRadius(tree);
  const cut=endOffset(tree)+2.5,limb=cut+.9;
  function contact(along:number,lift:number,radius:number){
    const p=onStem(tree,dir,along);
    return {kind:'support' as const,...p,y:heightAt(p.x,p.z)+lift,radius};
  }
  return {
    notch:contact(0,.88*tree.scale,radius),
    saw:contact(0,.915*tree.scale,radius),
    limb:contact(limb,2*radius,.38),
    buck:contact(cut,.38,.19),
    gather:contact(FORESTRY.pileOffsets.branches,.14,.25),
  };
}

/** All positions are relative to the same tree, including the saved centre of interaction. */
export function workStands(tree:Tree,dir:Point,from:Point,side:number){
  const targets=workTargets(tree,dir);
  const adjacent=(p:Point,d:number,s:number)=>({x:p.x+d*dir.x-s*side*dir.z,z:p.z+d*dir.z+s*side*dir.x});
  const start={x:from.x,z:from.z},radius=1+treeTrunkRadius(tree);
  const notch=onStem(tree,dir,radius),saw=onStem(tree,dir,-.12,1.16*side);
  const retreat=onStem(tree,dir,-2.35,2.35*side);
  const limb=adjacent(targets.limb,0,1.27),buck=adjacent(targets.buck,.22,1.04);
  // Leave room for the rolling logs and kneel beside the near end of the bundle.
  const gather=adjacent(targets.gather,-.45,1.45);
  // Project the finished stack (along world X) onto the return route. Include
  // the stagger of the cut ends and a little lateral lean on uneven ground.
  const centre=FORESTRY.pileOffsets.logs,halfLength=1.31;
  const halfWidth=.04+(volumePoints(tree)>1 ? .19 : 0);
  const margin=.7+halfLength*Math.abs(dir.z)+halfWidth*Math.abs(dir.x);
  const span=Math.max(.95,halfLength*Math.abs(dir.x)+halfWidth*Math.abs(dir.z));
  const before=onStem(tree,dir,centre+span+.26,margin*side),after=onStem(tree,dir,centre-span-.14,margin*side);
  const shoulder=onStem(tree,dir,0,radius*side);
  const diagonal=radius*Math.SQRT1_2;
  const front=onStem(tree,dir,diagonal,diagonal*side);
  const rear=onStem(tree,dir,-diagonal,diagonal*side);
  const routes={
    approach:[start,rear,shoulder,front,notch],
    circle:[notch,front,saw],
    retreat:[saw,retreat],
    limbWalk:[retreat,shoulder,limb],
    buckWalk:[limb,buck],
    gather:[buck,gather],
    return:[gather,before,after,shoulder,rear,start],
  };
  return {side,start,notch,saw,retreat,limb,buck,gather,targets,routes};
}
export type WorkStands=ReturnType<typeof workStands>;

/** Prefer a stance whose cuts sit at a natural working height, then test
 * every segment, including the retreat and the clear side of the timber. */
export function fellingFootwork(tree:Tree,dir:Point,from:Point,blockers:Collider[],access:TravelAccess,lockedSide?:number) {
  const local=blockers.filter(c=>Math.abs(c.x-tree.x)<6+('radius'in c?c.radius:c.halfX)
    &&Math.abs(c.z-tree.z)<6+('radius'in c?c.radius:c.halfZ));
  const choices=[1,-1].filter(side=>lockedSide===undefined||side===lockedSide).map(side=>{
    const plan=workStands(tree,dir,from,side);
    const lift=(name:keyof WorkStands['targets'])=>plan.targets[name].y-heightAt(plan[name].x,plan[name].z);
    const notch=lift('notch'),saw=lift('saw'),limb=lift('limb'),buck=lift('buck');
    // A walkable grade can still leave the blade below the feet or above the shoulders.
    const reachable=notch>=.23&&notch<=1.64&&saw>=.44&&saw<=1.62
      &&limb>=.18&&limb<=.8&&buck>=.1&&buck<=.75;
    return {plan,reachable,cost:Math.abs(limb-.53)+Math.abs(saw-1.08)+Math.abs(buck-.49)};
  });
  for(const {plan,reachable} of choices.sort((a,b)=>a.cost-b.cost)){
    if(!reachable)continue;
    if(Object.values(plan.routes).every(points=>points.every((p,i)=>!i||canWalkSegment(points[i-1],p,local,access))))return plan;
  }
  return null;
}
