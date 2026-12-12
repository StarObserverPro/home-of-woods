import * as THREE from 'three';
import {CABIN_DETAIL} from '../../content/cabin-detail.ts';
import {cabinRandom} from './geometry.ts';

type XYZ = [number,number,number];
type XY = [number,number];
// All anchors are in the same frame as the hewn cabin, before its single world scale.
export const VANE_PIN:XYZ = [0,6.91,2.81];
export const RAIN_CHAIN = {x:4.02,z:4.22,top:3.42,cups:5,step:.49,basinRadius:.54,waterMin:.128,waterMax:.382} as const;

/** Fold all the little carvings of one rigid assembly into one vertex-colour batch. */
function carving(){
  const positions:number[]=[],normals:number[]=[],colors:number[]=[];
  function add(g:THREE.BufferGeometry,paint:string,at:XYZ){
    const p=g.getAttribute('position'),n=g.getAttribute('normal'),color=new THREE.Color(paint);
    for(let i=0;i<(g.index?.count??p.count);i++){
      const j=g.index?g.index.getX(i):i;
      positions.push(p.getX(j)+at[0],p.getY(j)+at[1],p.getZ(j)+at[2]);
      normals.push(n.getX(j),n.getY(j),n.getZ(j));
      colors.push(color.r,color.g,color.b);
    }
    g.dispose();
  }
  return {
    board:(size:XYZ,at:XYZ,c:string,yaw=0,roll=0,pitch=0)=>add(new THREE.BoxGeometry(...size).rotateX(pitch).rotateZ(roll).rotateY(yaw),c,at),
    turned:(profile:XY[],at:XYZ,c:string,segments=10)=>add(new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),segments),c,at),
    lump:(size:XYZ,at:XYZ,c:string,roll=0)=>add(new THREE.IcosahedronGeometry(1).scale(...size).rotateZ(roll),c,at),
    relief:(contour:XY[],depth:number,at:XYZ,c:string)=>{
      const outline=new THREE.Shape(contour.map(([x,y])=>new THREE.Vector2(x,y)));
      add(new THREE.ExtrudeGeometry(outline,{depth,bevelEnabled:false}).translate(0,0,-depth/2),c,at);
    },
    peg:(at:XYZ)=>add(new THREE.CylinderGeometry(.101,.13,.081,9).scale(1,1,1.15).rotateX(Math.PI/2),'#c68e55',at),
    ring:(r:number,at:XYZ)=>add(new THREE.RingGeometry(r-.011,r,9).scale(.88,1.07,1),'#835035',at),
    finish(){
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
      g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      g.computeBoundingSphere();
      return g;
    },
  };
}

export function ridgeMount(){
  const b=carving(),[x,y,z]=VANE_PIN;
  // The saddle straddles the two pitches, with clearance for the optional ridge cap.
  for(const side of [-1,1])b.board([.54,.12,.38],[side*.28,6.12,z],'#72543d',0,-side*.43);
  b.turned([[.22,-.85],[.2,-.57],[.12,-.52],[.068,-.46],[.068,-.16],[.13,-.12],[.13,-.06],[.042,-.06],[.042,.045]],
    [x,y,z],'#68554a',8);
  b.lump([.155,.148,.155],[x,y-.31,z],'#e4aa54');
  return b.finish();
}

/** Two-sided fretwork: patinated tail, a russet body, carved wing and inlaid eyes. Faces -X. */
export function weathercock(){
  const b=carving();
  b.board([1.98,.073,.097],[0,0,0],'#825633');
  b.relief([[-1.22,0],[-.87,.15],[-.91,0],[-.87,-.15]],.105,[0,0,0],'#f8c46b');
  b.relief([[.63,0],[.84,.17],[1.14,.17],[.985,0],[1.14,-.17],[.84,-.17]],.085,[0,0,0],'#639780');
  for(const dx of [-.19,.09])b.board([.052,.29,.055],[dx,.158,0],'#e3ae51',0,.24);
  b.relief([[.18,.44],[.32,.75],[.49,.98],[.75,1.03],[.93,.93],[1.02,.71],[.83,.8],[.72,.76],[.94,.6],[.97,.39],[.78,.5],[.59,.48],[.43,.38]],.11,[0,0,0],'#326866');
  b.relief([[-.53,.66],[-.61,.85],[-.6,1.04],[-.49,1.13],[-.31,1.12],[-.2,1.01],[-.15,.8],[.06,.67],[.29,.68],[.47,.77],[.42,.51],[.25,.30],[.03,.235],[-.26,.26],[-.42,.43]],.143,[0,0,0],'#ce633a');
  b.relief([[-.54,1.06],[-.62,1.19],[-.49,1.18],[-.45,1.30],[-.34,1.18],[-.2,1.25],[-.21,1.10],[-.31,1.04]],.12,[0,0,0],'#bc3b29');
  b.relief([[-.58,1.02],[-.82,.895],[-.56,.875]],.096,[0,0,0],'#f4bb51');
  b.lump([.084,.129,.064],[-.59,.775,0],'#c64026');
  for(const side of [-1,1]){
    b.relief([[-.24,.60],[-.125,.68],[.055,.62],[.32,.59],[.165,.45],[-.032,.379],[-.18,.41]],.027,[0,0,side*.08],'#f0b655');
    b.relief([[.47,.72],[.56,.91],[.72,.935],[.82,.89],[.67,.877],[.55,.75]],.023,[0,0,side*.068],'#86c5a4');
    b.lump([.066,.066,.027],[-.481,.979,side*.081],'#ffe9a5');
    b.lump([.035,.035,.019],[-.502,.98,side*.098],'#2c2825');
  }
  return b.finish();
}

export function rainCatch(base:number){
  const b=carving(),{x,z,top,cups,step,basinRadius}=RAIN_CHAIN;
  const wood='#aa6e40',bark='#79533a',lip='#d09758',cord='#674331';
  // A pitched three-board trough runs along the right eave. Its elbow turns back
  // over the cabin footprint so the basin and chain never occupy a walkable tile.
  for(const offset of [-1,0,1]){
    b.board([offset ? .061 : .26,offset ? .217 : .069,6.94],[4.83+offset*.116,3.71+Math.abs(offset)*.084,.31],
      offset===0?bark:wood,0,0,.032);
  }
  for(const p of [-2.8,-.53,1.93,3.08]){
    b.board([.24,.43,.099],[4.74,3.808-p*.032,p],bark,0,.39);
    b.board([.39,.092,.12],[4.8,3.624-p*.032,p],cord);
  }
  const yaw=Math.atan2(.5,.81);
  for(const side of [-1,0,1])b.board([1.131,side ? .13 : .07,side ? .05 : .22],
    [4.425+side*.054,3.50+Math.abs(side)*.06,3.97+side*.092],side?wood:bark,yaw,.135);
  b.turned([[.013,top-step*cups],[.013,top+.08]],[x,0,z],cord,5);
  for(let i=0;i<cups;i++){
    const y=top-(i+1)*step;
    b.turned([[.044,0],[.101,.043],[.16,.157],[.16,.178],[.129,.178],[.081,.061],[.04,.025]],[x,y,z],i%2?wood:lip,7);
  }
  b.turned([[0,-.055],[.446,-.055],[basinRadius,.43],[.46,.45],[.377,.11],[0,.11]],[x,base,z],wood,14);
  for(const y of [.064,.334]){
    const r=.462+y*.19;
    b.turned([[r-.01,-.035],[r+.01,-.034],[r+.021,.026],[r+.007,.031]],[x,base+y,z],cord,14);
  }
  return b.finish();
}

export function dampMoss(){
  const b=carving(),f=CABIN_DETAIL.foundation;
  // Leave the stair opening and hanging fittings clear. Main cushions grow along
  // the bedding seam and on the narrow ledge below the floor.
  const clusters=[[-4.2,f.top],[-3.77,f.top],[-3.05,f.course],[-2.89,f.course],
    [-2.34,f.top],[1.5,f.course],[1.76,f.course],[2.42,f.top],[3.39,f.top],[3.72,f.top],[4.14,f.course]];
  const tones=['#71803d','#899946','#afaf53','#5f763e','#98a453'];
  for(const [i,[x,y]] of clusters.entries()){
    const s=CABIN_DETAIL.seed+i;
    for(let k=0;k<3;k++){
      const w=.085+cabinRandom(s,k)*.13;
      b.lump([w*1.05,w*.54,w*.69],[x+(k-1)*.151,y+(cabinRandom(s,k+10)-.5)*.065,
        f.halfDepth-.035+cabinRandom(s,k+18)*.074],tones[(i*3+k)%tones.length],(cabinRandom(s,k+30)-.5)*.7);
    }
    if(i%3===0)for(const side of [-1,1]){
      b.board([.014,.15,.014],[x+side*.055,y+.098,f.halfDepth+.034],'#90773c',0,-side*.34);
      b.lump([.036,.045,.022],[x+side*.081,y+.17,f.halfDepth+.034],'#c7a048',side*.46);
    }
  }
  return b.finish();
}

/** End grain from the old roof boards left as pegs in the new door braces. */
export function endGrain(){
  const b=carving();
  for(const [i,x] of [-1.78,.58].entries()){
    for(const y of [1.19,2.56]){
      const grain=x+(i ? .011 : -.009);
      b.peg([x,y,3.702]);
      for(const r of [.044,.078])b.ring(r,[grain,y+.007,3.744]);
      b.lump([.022,.026,.012],[grain,y+.007,3.744],'#7c4f33');
    }
  }
  return b.finish();
}
