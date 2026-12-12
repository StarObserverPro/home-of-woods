import {MERCHANT_SCENE as route,merchantVisitAt} from '../content/merchant.ts';

const {parked,wagon,approachLength,turnLength,exitLength}=route;
const side=parked.x-wagon.x,lead=parked.z-wagon.z;
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;

// The walker stays beside the donkey, outside the turn. Integrate the
// centreline once, then parameterize the whole convoy by the walker's
// distance. The cart travels a shorter arc than the handler.
function makeTurn(){
  const points:{x:number;z:number;px:number;pz:number;yaw:number;facing:number;walked:number;rolled:number}[]=[];
  let x:number=wagon.x,z:number=wagon.z,lastYaw=0,walked=0;
  const count=96;
  for(let i=0;i<=count;i++){
    const u=i/count,yaw=-Math.PI*u*u*(3-2*u);
    const mid=(lastYaw+yaw)*.5;
    if(i){
      x+=Math.sin(mid)*turnLength/count;z+=Math.cos(mid)*turnLength/count;
    }
    const px=x+side*Math.cos(yaw)+lead*Math.sin(yaw),pz=z-side*Math.sin(yaw)+lead*Math.cos(yaw);
    const prior=points.at(-1);
    if(prior)walked+=Math.hypot(px-prior.px,pz-prior.pz);
    const rate=-6*Math.PI*u*(1-u);
    const facing=yaw+Math.atan2(lead*rate,turnLength-side*rate);
    points.push({x,z,px,pz,yaw,facing,walked,rolled:turnLength*u});
    lastYaw=yaw;
  }
  return points;
}
const turn=makeTurn(),end=turn[turn.length-1];
function outbound(distance:number){
  if(distance>=end.walked){
    const tail=distance-end.walked;
    return {...end,z:end.z-tail,pz:end.pz-tail,rolled:turnLength+tail};
  }
  const i=turn.findIndex(point=>point.walked>distance);
  const a=turn[i-1],b=turn[i],u=(distance-a.walked)/(b.walked-a.walked);
  return {x:lerp(a.x,b.x,u),z:lerp(a.z,b.z,u),px:lerp(a.px,b.px,u),pz:lerp(a.pz,b.pz,u),
    yaw:lerp(a.yaw,b.yaw,u),facing:lerp(a.facing,b.facing,u),rolled:lerp(a.rolled,b.rolled,u)};
}

// Ramp only at the halt. Long smoothstep ramps made the short visitor
// sprint through the middle of the shot and shuffle at both ends.
function fromRest(t:number,ramp:number){
  return (t<ramp?t*t/(2*ramp):t-ramp/2)/(1-ramp/2);
}
export function caravanPose(time:number){
  const visit=merchantVisitAt(time);
  if(!visit.active)return null;
  if(visit.departing){
    const distance=fromRest(1-visit.travel,.035)*(end.walked+exitLength);
    const pose=outbound(distance);
    return {...pose,walked:approachLength+distance,rolled:approachLength+pose.rolled,parked:false,departing:true,
      weight:Math.min(1,distance/.22)};
  }
  const left=approachLength*fromRest(1-visit.travel,.075);
  return {x:wagon.x,z:wagon.z-left,px:parked.x,pz:parked.z-left,yaw:0,facing:0,
    walked:approachLength-left,rolled:approachLength-left,parked:visit.parked,departing:false,weight:Math.min(1,left/.22)};
}
