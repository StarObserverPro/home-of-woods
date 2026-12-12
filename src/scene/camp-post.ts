import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {readPost,snailPost,arrived} from '../domain/camp-post.ts';
import type {OwnedItem} from '../domain/owned-items.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import {HOUSING} from '../content/housing.ts';
import {campBoard} from './camp-timber.ts';
import {woodMaterial} from './wood-grain.ts';
import type {Resources} from './resources.ts';

type Part=[THREE.BufferGeometry,string];
type Vec=[number,number,number];
/** One indexed batch per moving part. Tint is per vertex, no texture or light allocation. */
function batch(parts:Part[],wood=false){
  const pieces=parts.map(([g,hex])=>{
    const color=new THREE.Color(hex),p=g.getAttribute('position'),rgb=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++)color.toArray(rgb,i*3);
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    if(!wood)g.deleteAttribute('uv');
    if(!g.index){g.setIndex(Array.from({length:p.count},(_,i)=>i));}
    return g;
  });
  const merged=mergeGeometries(pieces,false);
  for(const part of pieces)part.dispose();
  if(!merged)throw Error('Cannot batch note box');
  merged.computeBoundingSphere();return merged;
}
const oval=(center:Vec,radius:Vec,color:string):Part=>[new THREE.SphereGeometry(1,9,6).scale(...radius).translate(...center),color];
function stroke(points:Vec[],radius:number,color:string):Part{
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  return [new THREE.TubeGeometry(curve,Math.max(3,points.length-1),radius,5,false),color];
}
function casework(){
  const boards:Part[]=[];
  function plank(size:Vec,at:Vec,color:string,tilt=0){
    boards.push([campBoard(size,'post-'+boards.length,{finish:'worked',fitted:true}).rotateX(tilt).translate(...at),color]);
  }
  // Local +Z is outward. Cleats meet the log face at 3.24, the tray extends past the post slot.
  const pine='#b48051',amber='#e5b977',dark='#7a4832';
  for(const side of [-1,1]){
    plank([.10,.64,.12],[side*.33,0,-.10],dark);
    plank([.08,.61,.4],[side*.48,.005,.16],pine);
    plank([.13,.125,.065],[side*.375,.098,.33],amber);
  }
  plank([.88,.61,.055],[0,.005,-.0125],'#563831');
  plank([.88,.33,.065],[0,-.13,.33],pine);
  plank([.88,.15,.065],[0,.235,.33],amber);
  plank([1.48,.09,.82],[0,-.34,.305],dark);
  plank([1.30,.095,.63],[0,.358,.18],'#52726a',.09);
  plank([1.33,.07,.07],[0,.335,.504],'#38635d',.09);
  return batch(boards,true);
}
function trims(){
  const parts:Part[]=[];
  // A shallow brass envelope inlay, a latch and a pair of studs.
  const brass='#f4bf68';
  for(const x of [-.37,.37])parts.push(oval([x,-.135,.364],[.033,.033,.021],brass));
  parts.push(stroke([[-.145,-.087,.387],[0,-.17,.387],[.145,-.087,.387]],.012,brass));
  parts.push([new THREE.CylinderGeometry(.032,.032,.29,8).rotateX(Math.PI/2).translate(.495,.042,.432),'#6d4827']);
  parts.push([new THREE.BoxGeometry(.328,.173,.023).translate(0,-.137,.37),'#61372b']);
  parts.push(oval([0,-.16,.39],[.025,.025,.022],brass));
  return batch(parts);
}
function courier(){
  const parts:Part[]=[];
  const gold='#e3b667',skin='#9db866',ink='#322722';
  parts.push(oval([0,.044,0],[.253,.047,.082],skin),oval([.143,.118,0],[.082,.122,.081],skin));
  const shell:Vec=[-.046,.185,0];
  parts.push(oval(shell,[.16,.16,.126],'#be6439'));
  const whorl:Vec[]=[];
  for(let i=0;i<=36;i++){
    const r=.009+.0037*i,angle=i*.302;
    whorl.push([shell[0]+Math.cos(angle)*r,shell[1]+Math.sin(angle)*r,.126*Math.sqrt(1-r*r/.0256)]);
  }
  parts.push(stroke(whorl,.014,gold));
  for(const side of [-1,1]){
    const tip:Vec=[.173+.051*side,.305,.038+.038*side];
    parts.push(stroke([[.14,.17,0],tip],.014,skin),oval(tip,[.028,.028,.028],'#fff4cc'),
      oval([tip[0]+.01,tip[1],tip[2]+.017],[.014,.014,.014],ink));
  }
  parts.push(stroke([[.128,.155,.078],[.15,.14,.079],[.169,.157,.071]],.006,ink));
  return batch(parts);
}
function envelope(){
  return batch([
    [new THREE.BoxGeometry(.415,.21,.022),'#fff0c0'],
    stroke([[-.197,.096,.014],[0,-.026,.014],[.197,.096,.014]],.008,'#a27041'),
    oval([0,-.019,.021],[.034,.034,.018],'#c0432e'),
  ]);
}
function flag(){
  const pennant=new THREE.Shape();
  pennant.moveTo(0,.29);pennant.lineTo(.195,.29);pennant.lineTo(.14,.36);pennant.lineTo(.195,.436);pennant.lineTo(0,.436);
  return batch([
    [new THREE.CylinderGeometry(.019,.019,.444,6).translate(0,.222,0),'#f4c666'],
    [new THREE.ExtrudeGeometry(pennant,{depth:.018,bevelEnabled:false}),'#d65534'],
    oval([0,0,.018],[.042,.042,.032],'#ffcf6b'),
  ]);
}
/** Resources caches both the model batches and materials across moves and save reloads. */
export function noteBoxFactory(r:Resources){
  let tint:THREE.MeshStandardMaterial|undefined,wood:THREE.MeshStandardMaterial|undefined;
  return (item:OwnedItem)=>{
    const root=new THREE.Group(),anchor=HOUSING.noteBox.anchor;
    root.position.set(anchor.x,anchor.y,anchor.z);
    tint??=r.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8}));
    wood??=woodMaterial(r,'#ffffff',.84,true);
    function part(name:string,build:()=>THREE.BufferGeometry,material=tint!){
      const mesh=new THREE.Mesh(r.geometry(name,build),material);
      mesh.name=name;mesh.receiveShadow=true;root.add(mesh);return mesh;
    }
    part('post-casework',casework,wood).castShadow=true;
    part('post-trim',trims);
    const signal=part('post-pennant',flag),paper=part('post-envelope',envelope);
    signal.position.set(.495,.042,.565);
    const snail=snailPost(item)?part('post-snail',courier):null;
    let previous:unknown,post:ReturnType<typeof readPost>=null;
    function update(box:OwnedItem,time:number,reduced:boolean,mode:WhimsyMode){
      if(previous!==box.post){previous=box.post;post=readPost(box);}
      const letter=post?.letter,waiting=letter&&arrived(letter,time);
      const bySnail=letter?.to==='snail'&&letter.replyAt!==null;
      const progress=bySnail?THREE.MathUtils.clamp((time-letter.sentAt)/Math.max(.001,letter.replyAt!-letter.sentAt),0,1):0;
      signal.rotation.z=waiting?0:letter?-.73:-1.51;
      const animate=bySnail&&snail&&!reduced&&mode==='full';
      const travel=animate?THREE.MathUtils.smoothstep(progress,.05,.85):0;
      const raise=animate?THREE.MathUtils.smoothstep(progress,.86,1):0;
      if(snail){
        snail.visible=mode!=='off';
        snail.position.set(animate?-.48+.515*travel:waiting?.035:-.45,-.294,.555);
        snail.rotation.z=animate?.032*Math.sin(travel*Math.PI*6):0;
      }
      paper.visible=!!waiting||!!animate;
      if(paper.visible){
        // The envelope rides on the shell, then slips under the rain guard.
        const seated=waiting?1:raise;
        paper.position.set(animate?snail!.position.x-.035:0,.149+.03*seated,.555-.154*seated);
        paper.rotation.x=.53*seated;
        paper.rotation.z=(1-seated)*.075*Math.sin(travel*Math.PI*4);
      }
    }
    return {root,update};
  };
}
