import * as THREE from 'three';
import type {Resources} from './resources.ts';

// The roll is 200 by 100 in the paper cutter's coordinates. All cutouts share
// one opaque draw. Vertex order gives us overprinting like layers of dyed hide.
const ink=0x341828, sepia=0x79362a, red=0xb84526, ochre=0xe38737, light=0xffe4a0;
const palette=new Map([ink,sepia,red,ochre,light,0xffbc5b,0xffcf76,0xf4a042,0xfff1be]
  .map(n=>[n,new THREE.Color(n)] as const));
const TAU=Math.PI*2;
const maxPoints=1536;

export function createShadowPlay(r:Resources){
  const geometry=r.own(new THREE.BufferGeometry());
  const attr=()=>new THREE.BufferAttribute(new Float32Array(maxPoints*3),3).setUsage(THREE.DynamicDrawUsage);
  const xyz=attr(),rgb=attr();
  geometry.setAttribute('position',xyz);
  geometry.setAttribute('color',rgb);
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,.6,0),1.4);
  // At oblique angles coplanar triangles quantise to different depths.
  // Test all colours against the camp only, then write one continuous
  // rectangle so smoke behind the linen stays behind it. Both sides work.
  const paper=new THREE.Mesh(geometry,r.own(new THREE.MeshBasicMaterial({
    vertexColors:true,side:THREE.DoubleSide,toneMapped:false,depthWrite:false,
  })));
  paper.renderOrder=8;
  const backing=new THREE.Mesh(r.geometry('play-linen-depth',()=>new THREE.PlaneGeometry(2.4,1.2)),
    r.own(new THREE.MeshBasicMaterial({side:THREE.DoubleSide,colorWrite:false})));
  backing.name='shadow-play:linen-depth';
  backing.position.y=.6;
  backing.renderOrder=paper.renderOrder+1;
  paper.add(backing);
  paper.name='shadow-play:backlit-hide';
  let cursor=0;
  function point(x:number,y:number,c:THREE.Color){
    if(cursor>=maxPoints)throw Error('Too many pieces on the hearth screen');
    xyz.setXYZ(cursor,(x-100)*.012,y*.012,0);rgb.setXYZ(cursor,c.r,c.g,c.b);cursor++;
  }
  // Convex pieces, wound in either direction. Concave forms are assembled
  // from several pieces, so a page turn never asks a triangulator to run.
  function cut(tone:number,...coords:number[]){
    const c=palette.get(tone)!;
    for(let i=4;i<coords.length;i+=2){
      point(coords[0],coords[1],c);point(coords[i-2],coords[i-1],c);point(coords[i],coords[i+1],c);
    }
  }
  function oval(tone:number,x:number,y:number,w:number,h=w,a=0,n=12){
    const c=palette.get(tone)!;
    const ca=Math.cos(a),sa=Math.sin(a);
    let lastX=x+w*ca,lastY=y+w*sa;
    for(let i=1;i<=n;i++){
      const step=TAU*i/n,u=Math.cos(step)*w,v=Math.sin(step)*h;
      const nx=x+u*ca-v*sa,ny=y+u*sa+v*ca;
      point(x,y,c);point(lastX,lastY,c);point(nx,ny,c);
      lastX=nx;lastY=ny;
    }
  }
  function stick(tone:number,x:number,y:number,x2:number,y2:number,d:number){
    const h=d/(Math.hypot(x-x2,y-y2)||1),u=(y2-y)*h,v=(x-x2)*h;
    cut(tone,x+u,y+v,x2+u,y2+v,x2-u,y2-v,x-u,y-v);
  }
  function pine(x:number,y:number,h:number,shade=ink,lean=0){
    cut(shade,x-2,y,x+2,y,x+lean,y+h);
    for(let j=0;j<3;j++){
      const r=h*(.34-.063*j),u=x+lean*(.4+.2*j),v=y+h*(.19+.18*j);
      cut(shade,u-r,v,u+r,v,u+lean*.25,v+h*.45);
    }
  }
  function cabin(x:number,y:number,lit:boolean){
    cut(ink,x-26,y,x+26,y,x+26,y+31,x-26,y+31);
    cut(ink,x-37,y+29,x,y+53,x+37,y+29);
    stick(ink,x+19,y+34,x+19,y+49,3);
    const c=lit?light:sepia;
    for(const u of [-12,-2])for(const v of [7,17])cut(c,x+u,y+v,x+u+8,y+v,x+u+8,y+v+8,x+u,y+v+8);
  }
  function acorn(x:number,y:number,s:number){
    oval(red,x,y,s*.77,s);
    oval(ink,x,y+s*.56,s*.88,s*.43);
    stick(ink,x,y+s*.72,x+4,y+s*1.25,1.6);
    oval(light,x+s*.39,y-s*.24,s*.11,s*.25,-.25);
  }
  function rain(q:number){
    for(let i=0;i<13;i++){
      const x=21+13*i,y=68+((i*13+q*65)%19);
      stick(sepia,x,y,x+3,y+5,.7);
    }
  }
  function print(story:string,act:number,phase:number){
    cursor=0;
    const p=phase*phase*(3-2*phase), hop=Math.sin(p*Math.PI), sway=Math.sin(4*p*Math.PI)*hop;
    // Ochre edge, cream heart, a horizon and a few pinholes cut by hand.
    cut(ochre,0,0,200,0,200,100,0,100);
    cut(0xf4a042,5,5,195,5,195,95,5,95);
    cut(0xffbc5b,8,8,192,8,192,92,8,92);
    oval(0xffcf76,100,48,89,43,0,28);oval(light,103,46,67,35,0,28);
    oval(0xfff1be,story==='owl-watch'?59:142,69,16,16,0,23);
    cut(ochre,5,12,5,39,28,52,97,11);cut(ochre,90,12,164,45,195,37,195,12);
    cut(red,6,9,6,28,45,34,106,9);cut(red,92,8,171,37,194,24,194,8);
    for(const [x,y] of [[42,77],[115,84],[162,61],[79,73]]){
      cut(light,x-3,y,x,y+5,x+3,y,x,y-5);
    }
    pine(21,12,44,sepia);pine(175,14,52,sepia);pine(188,12,23);
    if(story==='owl-watch'){
      const y=36+2*hop;
      stick(ink,14,13,163,36,3);stick(ink,52,19,39,40,2);
      if(act<2){
        oval(ink,111,y+13,20,22);oval(ink,111,y+29+sway,23,17);
        for(const d of [-1,1]){
          cut(ink,111+d*20,y+31,111+d*23,y+50,111+d*4,y+42);
          oval(light,111+d*9,y+29+sway,8,8);
          oval(ink,111+d*9+2*hop,y+29+sway,3.6,act===1?1.2:5);
          oval(sepia,111+d*18,y+8,5,15,d*(.3+.7*hop));
        }
        cut(ochre,107,y+24,115,y+24,111,y+17);
        if(act===1)for(let i=0;i<3;i++)stick(ink,137,62,147+i*4,64+i*7,1);
      }else{
        const x=105+12*sway,y=69-46*p;
        oval(ink,x,y,29,9,.65);stick(ink,x-30,y-23,x+20,y+15,1.2);
        for(let i=-2;i<3;i++)stick(ochre,x+i*6,y+i*4,x+i*6+2,y+i*4+8,.7);
      }
    }else if(story==='mushroom-letter'){
      if(act!==1)rain(p);
      for(const [x,h] of [[56,26],[138,34],[94,50]]){
        const top=14+h;
        oval(ink,x,14+h/2,h*.13,h*.6,.06);
        oval(ink,x,top,h*.74,h*.35,sway*.06);
        oval(red,x,top+4,h*.67,h*.27,sway*.06);
        for(const d of [-1,0,1])oval(light,x+d*h*.36,top+(d?5:10),h*.066);
      }
      const x=act===2?72:121+9*p,y=act===1?56+p*16:27+hop*10;
      oval(ink,x,y,17,7,.5+sway*.2);
      stick(light,x-12,y-6,x+12,y+6,.8);
    }else if(story==='cabin-window'||story==='rain-shelter'){
      const guest=story==='rain-shelter';
      if(guest&&act<2)rain(p);
      cabin(guest?(act===2?102:70):87,13,act>0);
      if(guest){
        for(const d of [-1,1]){
          const x=act===2?102+d*(35+21*p):127+d*(act===0?17+9*(1-p):10);
          oval(ink,x,44,6);cut(ink,x-9,16,x-4,40,x+4,40,x+9,16);
          stick(ochre,x-5,37,x+5,37,2);
          cut(ink,x-11,46,x,53,x+10,46);
          if(act===1)oval(light,x-4*d,29,5,3);
        }
        if(act<2)stick(ink,70,66,act===0?126:149,56,2);
      }else{
        pine(48,13,63);
        pine(151-(act===2?28:10)*p,14,69-(act===1?24*p:0),sepia,-9);
      }
    }else if(story==='three-stones'){
      for(let i=0;i<3;i++)oval(ink,53+43*i,19,24-4*i,14-i*3);
      for(let i=0;i<4;i++)stick(red,35+36*i,act===0?21+6*hop:16,63+36*i,act===0?21+6*hop:16,1.2);
      if(act>0){
        const x=61+16*p,y=50+10*hop,d=act===2?-1:1;
        oval(ink,x,y,24,13);
        for(const side of [-1,1])stick(ink,x+side*11,y,x+side*(14+6*hop),31+6*hop,2.5);
        stick(ink,x+d*14,y,x+d*23,y+17,6);
        oval(ink,x+d*26,y+17,12,7,-d*.34);
        oval(light,x+d*27,y+19,1.7);
        cut(ink,x+d*17,y+21,x+d*23,y+21,x+d*10,y+32);
        stick(ink,x+d*23,y+22,x+d*19,y+30,2);stick(ink,x+d*19,y+30,x+d*12,y+30,1.4);
      }
    }else if(story==='bread-market'||story==='acorn-year'){
      const market=story==='bread-market',x=54+34*p,y=38+10*hop;
      if(!market){
        stick(ink,30,78,151,89,3);
        for(let i=0;i<5;i++)oval(ink,47+i*20,78+i*2,12,5,-.64);
      }
      if(act<2){
        oval(ink,x-23,y+13,17,22,.7);oval(light,x-21,y+14,8,11,.7);
        oval(ink,x,y,18,17);oval(ink,x+12,y+14,13,11);
        cut(ink,x+3,y+18,x+7,y+32,x+17,y+19);oval(light,x+16,y+16,2);
        stick(ink,x+5,y-5,x+21,y-10+hop*6,2);
        if(market){
          const end=act===0?23:12;
          oval(ink,131,27,end,12);
          for(const u of [-1,0,1])stick(ochre,129+u*.4*end,37,133+u*.4*end,31,1.4);
          if(act===1)acorn(115,44+5*hop,7);
        }else for(let i=0;i<(act===0?3:1);i++)acorn(113+19*i,65-p*39+5*i,9);
      }else acorn(100,64-23*p,24);
    }else if(story==='warm-ash'){
      for(const side of [-1,1])stick(ink,100+side*39,18,100-side*37,30,5);
      const h=(act===0?39:act===1?21:10)*(1+.28*sway);
      for(const d of [-1,0,1]){
        const x=100+17*d;
        cut(red,x-14,28,x+7*sway,28+h*(d?.68:1),x+14,28);
      }
      if(act===1)stick(ink,166,72,90+30*p,31,2.3);
      oval(0xfff1be,98,30,6,3+3*hop);
    }else if(story==='silent-mill'){
      oval(ink,100,30,44,16);oval(sepia,100,46,43,15);oval(ink,100,52,43,14);
      stick(ink,100,51,100,77,4);
      const a=(act===0?p*.83:.94)*Math.PI;
      stick(ink,100,67,100+49*Math.cos(a),67+11*Math.sin(a),3.6);
      if(act===1)for(let i=0;i<12;i++)oval(light,69+4*i+26*p,45+Math.sin(i)*6+p*20,1.7);
      if(act===2)for(let i=0;i<3;i++)oval(sepia,148+7*i,26+i*4,2);
    }else{
      pine(111,14,75,ink,-17);
      const x=act===0?47+p*62:act===1?123-59*p:113+p*46;
      for(let i=0;i<4;i++)oval(ink,x-9*i,19+(i%2)*7,4.6,2.3,-.2);
      if(act===1){
        oval(ink,92,19,14,6);
        for(const u of [86,93,100])stick(ochre,u,24,u+3,20,1);
      }
      if(act===2)for(let i=0;i<3;i++)stick(sepia,125+i*6,55,137+i*8,61+i*5,1.4);
    }
    // Stage sill, woven border and tasselled corners.
    cut(ink,4,3,196,3,196,13,4,13);
    for(const x of [3,197])stick(ink,x,2,x,98,2);
    for(const y of [3,97])stick(ink,2,y,198,y,2);
    for(let i=0;i<15;i++){const x=16+12*i;cut(ochre,x-4,9,x,12,x+4,9,x,6);}
    for(const d of [-1,1]){
      const x=d<0?4:196;
      cut(ink,x,96,x,62,x-31*d,96);oval(ochre,x-d*8,87,4);
    }
    geometry.setDrawRange(0,cursor);
    for(const b of [xyz,rgb]){b.clearUpdateRanges();b.addUpdateRange(0,cursor*3);b.needsUpdate=true;}
  }
  return {paper,print};
}
