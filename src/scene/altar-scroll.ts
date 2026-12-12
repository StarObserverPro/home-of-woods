import * as THREE from 'three';
import {ALTAR_LAYOUT,oracleFor} from '../content/altar.ts';
import type {SceneAppearance} from '../content/scene-props.ts';
import {VegetationBuilder,V} from './expedition-vegetation-geometry.ts';
import {leaf} from './altar-stonework.ts';
import type {Resources} from './resources.ts';

function oracleInk(r:Resources){
  const canvas=typeof document==='undefined'?null:document.createElement('canvas');
  if(canvas){canvas.width=512;canvas.height=736;}
  const texture=r.own(canvas?new THREE.CanvasTexture(canvas):new THREE.DataTexture(new Uint8Array([228,215,173,255]),1,1));
  texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;
  let revision=0,last='';
  function draw(state:SceneAppearance){
    const key=state.altar+':'+state.offering+':'+(state.letter??'');
    if(last===key)return;
    last=key;revision++;
    const ctx=canvas?.getContext('2d');if(!ctx)return;
    const note=oracleFor(state.altar,state.offering,state.letter);
    const shade=ctx.createLinearGradient(0,0,0,736);
    for(const [k,c] of [[0,'#ae804c'],[.1,'#ebcd91'],[.24,'#ffeac0'],[.6,'#ffedbf'],[.91,'#efd7a4'],[1,'#af8053']] as const)shade.addColorStop(k,c);
    ctx.fillStyle=shade;ctx.fillRect(0,0,512,736);
    ctx.fillStyle='#5029090b';
    for(let i=0;i<1900;i++)ctx.fillRect((i*89.73)%512,(i*51.27)%736,2+Math.sin(i)*2,1.4);
    ctx.fillStyle='#b48c51';ctx.fillRect(23,0,4,736);ctx.fillRect(485,0,4,736);
    ctx.fillStyle='#4a5536';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='bold 50px "KaiTi","Noto Serif CJK SC",serif';ctx.fillText(note.title,256,133);
    ctx.strokeStyle='#ad8444';ctx.lineWidth=4;
    ctx.beginPath();ctx.moveTo(90,211);ctx.lineTo(221,211);ctx.moveTo(291,211);ctx.lineTo(422,211);ctx.stroke();
    ctx.save();ctx.translate(256,205);ctx.rotate(.785);ctx.fillStyle='#64935d';ctx.fillRect(-16,-16,32,32);ctx.restore();
    ctx.fillStyle='#304639';ctx.font='bold 84px "KaiTi","Noto Serif CJK SC",serif';
    note.lines.forEach((line,i)=>ctx.fillText(line,256,326+i*135,413));
    ctx.fillStyle='#b65231';ctx.save();ctx.translate(256,605);ctx.rotate(-.08);
    ctx.beginPath();ctx.roundRect(-42,-42,84,84,9);ctx.fill();
    ctx.fillStyle='#f9d295';ctx.font='bold 59px "Noto Serif CJK SC",serif';ctx.fillText('林',0,1);ctx.restore();
    texture.needsUpdate=true;
  }
  return {texture,draw,revision:()=>revision};
}

export function buildScroll(r:Resources,material:THREE.Material){
  const slot=ALTAR_LAYOUT.oracle;
  const group=new THREE.Group();group.name='altar-oracle-anchor';group.position.set(slot.x,slot.y,slot.z);group.rotation.y=.18;
  const ink=oracleInk(r);
  const page=r.geometry('altar:curled-letter',()=>{
    const g=new THREE.PlaneGeometry(1.12,1.61,6,12),p=g.getAttribute('position');
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i);
      p.setZ(i,.063*Math.cos(y*4.3)+.061*x*x+.024*Math.sin(y*7+x));
    }
    g.computeVertexNormals();return g;
  });
  const paper=new THREE.Mesh(page,r.own(new THREE.MeshBasicMaterial({map:ink.texture})));
  paper.name='altar-readable-oracle';group.add(paper);
  group.add(new THREE.Mesh(page,r.own(new THREE.MeshStandardMaterial({side:THREE.BackSide,color:'#d5bc89'}))));
  const wood=new VegetationBuilder('near');
  for(const side of [-1,1]){
    const y=.8*side;
    wood.branch([V(-.67,y,-.046),V(.67,y,-.046)],[.064,.064],'#784328',1,8);
    for(const x of [-.62,.62]){
      wood.branch([V(x-.036,y,-.046),V(x+.036,y,-.046)],[.083,.083],'#e7b960',0,8);
    }
    const x=.42*side;
    wood.branch([V(x,-.82,-.04),V(x,-1.02,-.025)],[.023,.018],'#ad6236',0,5);
    wood.add(leaf(V(x,-.975,-.025),V(x+.054*side,-1.26,.01),.073,.042,.057),'#f5bd50');
  }
  const frame=new THREE.Mesh(r.own(wood.finish()!),material);frame.castShadow=true;group.add(frame);
  group.traverse(o=>o.userData.propId=slot.id);
  return {group,paper,ink};
}
