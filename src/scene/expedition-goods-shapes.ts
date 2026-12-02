import * as THREE from 'three';
import {EXPEDITION_TIMBER_GRIP_OFFSET} from '../content/expedition-resources.ts';
import {V,VegetationBuilder} from './expedition-vegetation-geometry.ts';

type Point = readonly [number,number,number];
export type GoodShape = {
  grip: Point;
  otherGrip?: Point;
  toolContact?: Point;
  restingTilt?: number;
  geometry(): THREE.BufferGeometry;
};
export type TimberDimensions = {lengthMm:number;thicknessMm:number};

const stem='#788359', bark='#756148';
const UP=V(0,1,0);

/** Closed tapering wood or stem. End faces use the same rings as the side. */
export function goodsTube(builder:VegetationBuilder,points:THREE.Vector3[],radii:number[],colour:string,sides=7,ends=colour){
  const rings=points.map((point,index)=>{
    const direction=points[Math.min(index+1,points.length-1)].clone().sub(points[Math.max(0,index-1)]).normalize();
    const rotation=new THREE.Quaternion().setFromUnitVectors(UP,direction);
    return Array.from({length:sides},(_,side)=>{
      const angle=side*2*Math.PI/sides;
      return V(Math.cos(angle)*radii[index],0,Math.sin(angle)*radii[index]).applyQuaternion(rotation).add(point);
    });
  });
  const body:THREE.Vector3[]=[], faces:THREE.Vector3[]=[];
  const last=rings.length-1;
  for(let i=0;i<sides;i++){
    const j=(i+1)%sides;
    faces.push(points[0],rings[0][i],rings[0][j],points[last],rings[last][j],rings[last][i]);
    for(let row=0;row<last;row++){
      const a=rings[row][i],b=rings[row][j],c=rings[row+1][i],d=rings[row+1][j];
      body.push(a,c,b,b,c,d);
    }
  }
  paint(builder,body,colour);
  paint(builder,faces,ends);
}

function paint(builder:VegetationBuilder,vertices:THREE.Vector3[],colour:string){
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices.flatMap(point=>point.toArray()),3));
  builder.add(geometry,colour);
}

function surfaceOfRevolution(profile:readonly (readonly [number,number])[],segments:number){
  const points:number[]=[],indices:number[]=[],starts:number[]=[];
  for(const [radius,y] of profile){
    starts.push(points.length/3);
    for(let i=0;i<(radius===0?1:segments);i++){
      const angle=i*Math.PI*2/segments;
      points.push(Math.cos(angle)*radius,y,Math.sin(angle)*radius);
    }
  }
  for(let row=0;row<profile.length-1;row++)for(let i=0;i<segments;i++){
    const j=(i+1)%segments,a=starts[row],b=starts[row+1];
    if(profile[row][0]===0)indices.push(a,b+i,b+j);
    else if(profile[row+1][0]===0)indices.push(a+i,b,a+j);
    else indices.push(a+i,b+i,a+j,a+j,b+i,b+j);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function good(grip:Point,build:(builder:VegetationBuilder)=>void,restingTilt=0):GoodShape {
  return {grip,restingTilt,geometry(){
    const builder=new VegetationBuilder('mid');build(builder);return builder.finish()!;
  }};
}

const fruitPigments={
  'forest-berry':['#b64755','#a03949','#cc6872'],
  'red-forest-berry':['#c55654','#963642','#a9404b'],
  'blue-forest-berry':['#6177a7','#536395','#8295b6'],
} as const;
type Berry = keyof typeof fruitPigments;

function berries(kind:Berry){
  return good([0,0,0],builder=>{
    const join=V(0,-.043);
    goodsTube(builder,[V(0,.025),join],[.012,.010],stem,5);
    for(const [i,at] of [V(-.067,-.115,.01),V(.066,-.103,-.023),V(.018,-.179,.047)].entries()){
      goodsTube(builder,[join,at.clone().add(V(0,.039))],[.009,.006],stem,4);
      if(kind==='red-forest-berry'){
        const lobe=(j:number)=>V(Math.cos(j*2.4)*.032,Math.sin(j*2.4)*.027,Math.cos(j*.9)*.032).add(at);
        builder.cluster(at,V(.053,.057,.049),fruitPigments[kind][i],i,0);
        for(let j=0;j<4;j++)builder.cluster(lobe(j),V(.029,.032,.029),fruitPigments[kind][j%3],j+4,0);
      }else{
        const blue=kind==='blue-forest-berry';
        builder.cluster(at,blue?V(.067,.061,.065):V(.061,.074,.055),fruitPigments[kind][i],7+i,1);
        if(blue)builder.cluster(at.clone().add(V(.012,-.049,.017)),V(.023,.012,.023),'#384562',i,0);
      }
    }
  },.23*Math.PI);
}

function hazelnut(seed:boolean){
  return good([0,0,0],builder=>{
    goodsTube(builder,[V(0,.026),V(0,-.047)],[.012,.010],stem,5);
    for(const [index,x] of [-.062,.061].entries()){
      const crown=V(x,-.065,index*.027);
      goodsTube(builder,[V(0,-.042),crown],[.011,.008],stem,4);
      const shell=surfaceOfRevolution([[0,-.087],[.039,-.080],[.057,-.052],[.056,-.017],[.044,.015],[0,.026]],8);
      shell.translate(crown.x,crown.y-.039,crown.z);
      builder.add(shell,seed?'#928354':index?'#98633d':'#b37e50');
      // Petals continue around the nut as a fringed involucre.
      for(let petal=0;petal<6;petal++){
        const angle=petal*Math.PI/3;
        const husk=V(Math.cos(angle)*.048,-.023,Math.sin(angle)*.049).add(crown);
        const scale=V(.020,.044+(petal%2)*.013,.021);
        builder.cluster(husk,scale,seed?'#a49a54':petal%2?'#75874b':'#a0a261',petal,0);
      }
    }
  },.19*Math.PI);
}

function beechNut(){
  return good([.018,.113,0],builder=>{
    // An open burr sits under two angular beechnuts. The clasp point is a shell shoulder.
    for(const [i,angle] of [0,Math.PI/2,Math.PI,Math.PI*1.5].entries()){
      const side=V(Math.cos(angle),0,Math.sin(angle));
      const husk=side.clone().multiplyScalar(.070).setY(.033);
      builder.cluster(husk,V(.060,.039,.061),i%2?'#855f41':'#a67a51',i,0);
      for(const lift of [-.024,.024])goodsTube(builder,[husk.clone().add(V(0,.013,lift)),
        husk.clone().addScaledVector(side,.042).add(V(0,.020,lift))],[.012,.003],'#705335',4);
    }
    for(const [index,x] of [-.053,.037].entries()){
      const nut=surfaceOfRevolution([[0,.027],[.048,.046],[.051,.091],[.031,.138],[0,.161]],3);
      nut.scale(1,1,.86);nut.rotateY(.44+index*.61);nut.translate(x,0,index*.011);
      builder.add(nut,index?'#8c5137':'#ab7250');
    }
  });
}

function resin(){
  return good([0,.059,.117],builder=>{
    const bead=surfaceOfRevolution([[0,-.128],[.027,-.095],[.062,-.019],[.071,.036],[.049,.092],[0,.122]],9);
    bead.scale(1,1,.81);bead.translate(0,0,.052);
    builder.add(bead,'#b6752b');
    const warm=surfaceOfRevolution([[0,-.047],[.019,-.037],[.039,.011],[.044,.049],[.028,.084],[0,.094]],8);
    warm.scale(1,1,.58);warm.translate(-.009,0,.077);
    builder.add(warm,'#e0a645');
    builder.cluster(V(-.021,.054,.102),V(.019,.039,.013),'#efd182',45,0);
  },.23*Math.PI);
}

function coniferCone(pine:boolean){
  const length=pine?.228:.302,radius=pine?.107:.075;
  return good([0,length*.54,radius*.69],builder=>{
    builder.add(surfaceOfRevolution([[0,0],[radius*.51,.019],[radius,.062],[radius*.83,length*.70],[radius*.29,length*.91],[0,length]],9),
      pine?'#805538':'#76533a');
    for(let row=0;row<4;row++)for(let i=0;i<6;i++){
      const angle=(i+row*.48)*Math.PI/3,reach=radius*(row===3?.56:row===0?.70:.86);
      const center=V(Math.cos(angle)*reach,length*(.16+row*.184),Math.sin(angle)*reach);
      const scales=new THREE.IcosahedronGeometry(1,0);
      scales.scale(radius*.47,length*.10,radius*.31);
      scales.rotateZ((pine?.33:.56)*(i%2?1:-1));scales.rotateY(-angle);scales.translate(...center.toArray());
      builder.add(scales,(pine?['#9f6f47','#ba8b56']:['#ae845b','#987552'])[(row+i)%2]);
    }
  },.39*Math.PI);
}

function mapleSeed(){
  return good([0,.047,0],builder=>{
    for(const side of [-1,1]){
      builder.cluster(V(side*.035,.031,.007),V(.047,.030,.026),'#9a834e',side,0);
      const join=V(side*.027,.030,0), near=V(side*.119,.034,.016), blade=V(side*.128,.042,.107),
        end=V(side*.215,.045,.172), heel=V(side*.184,.028,.009), ridge=V(side*.121,.053,.065);
      const rim=[join,near,heel,end,blade],below=ridge.clone().add(V(0,-.024,0));
      const points:THREE.Vector3[]=[];
      for(const [i,point] of rim.entries()){
        const next=rim[(i+1)%rim.length];
        points.push(...(side>0?[point,ridge,next,point,next,below]:[point,next,ridge,point,below,next]));
      }
      paint(builder,points,side>0?'#c3ae66':'#ad9e60');
      goodsTube(builder,[join,near,end],[.009,.007,.003],'#b0a162',4);
    }
  });
}

function catkin(birch:boolean){
  return good([0,.052,.016],builder=>{
    goodsTube(builder,[V(-.114,.014),V(0,.039),V(.116,.050,.012)],[.014,.017,.009],stem,5);
    for(let i=0;i<7;i++){
      const x=i*.029-.091,y=.040+i*.004,z=Math.cos(i*2.1)*.02;
      if(birch){
        builder.cluster(V(x,y,z),V(.032,.038,.037),i%2?'#97764e':'#b39060',i,0);
        builder.cluster(V(x+.007,y+.021,z),V(.020,.024,.030),'#ceb37c',i+19,0);
      }else{
        builder.cluster(V(x,y,z),V(.025,.023,.023),'#85804d',i,0);
        builder.cluster(V(x+.006,y+.021,z),V(.031,.036,.029),i%2?'#eee3be':'#d7d0b1',i+19,0);
      }
    }
  });
}

const groundFungi={
  mushroom:['#a95e48','#d28b61','#dbcba9'],
  'conifer-mushroom':['#885e43','#bc8a5d','#dfceb0'],
  'hardwood-mushroom':['#c29b63','#e1bf83','#e5d4a9'],
} as const;
type GroundFungus = keyof typeof groundFungi;
function groundFungus(kind:GroundFungus){
  return good([0,.120,0],builder=>{
    const colours=groundFungi[kind];
    for(const [i,point] of [V(0,0,0),V(-.117,.003,.021)].entries()){
      const scale=i===0?1:.66;
      goodsTube(builder,[point,point.clone().add(V(.012*scale,.171*scale))],[.030*scale,.023*scale],colours[2],7);
      const cap=surfaceOfRevolution([[0,.135],[.077,.143],[.125,.164],[.137,.184],[.105,.219],[.055,.248],[0,.253]],11);
      cap.scale(scale,scale,scale);cap.translate(point.x+.012*scale,point.y,point.z);builder.add(cap,colours[i%2]);
      const gill=surfaceOfRevolution([[0,.145],[.069,.145],[.112,.164],[.075,.176],[0,.164]],10);
      gill.scale(scale,scale,scale);gill.translate(point.x+.012*scale,point.y-.003,point.z);builder.add(gill,colours[2]);
    }
  });
}

const barkFungi={
  'wood-mushroom':['#d2c7ad','#ac987c','#e6d4ab'],
  'shelf-mushroom':['#d38c47','#f0b866','#b86e38'],
  'wood-ear':['#834e42','#9d6655','#663c36'],
} as const;
type BarkFungus = keyof typeof barkFungi;

/** Offset sheets and a closed rim describe the thin shelf rather than a full blob. */
function barkFan(builder:VegetationBuilder,kind:BarkFungus,center:THREE.Vector3,scale:number){
  const ear=kind==='wood-ear',shelf=kind==='shelf-mushroom';
  const rows=4,segments=8,span=ear?1.40:1.21;
  const point=(row:number,col:number,top:boolean)=>{
    const t=.028+.972*row/rows,u=col/segments*2-1,a=u*span;
    const x=Math.sin(a)*t*.157,z=(Math.cos(a)*.76+.24)*t*.191;
    const y=ear?t*t*(.154+Math.abs(u)*.038):t*.028+Math.sin(t*Math.PI)*(shelf?.020:.046);
    const thickness=(ear?.008:.013)*(1-t*.50);
    return V(x,y+(top?thickness:-thickness),z-.007).multiplyScalar(scale).add(center);
  };
  const top:THREE.Vector3[]=[],outer:THREE.Vector3[]=[],bottom:THREE.Vector3[]=[],rim:THREE.Vector3[]=[];
  for(let row=0;row<rows;row++)for(let col=0;col<segments;col++){
    const a=point(row,col,true),b=point(row,col+1,true),c=point(row+1,col,true),d=point(row+1,col+1,true);
    (row===rows-1?outer:top).push(a,c,b,b,c,d);
    const e=point(row,col,false),f=point(row,col+1,false),g=point(row+1,col,false),h=point(row+1,col+1,false);
    bottom.push(e,f,g,f,h,g);
  }
  const edge=(row:number,col:number,nextRow:number,nextCol:number)=>{
    const a=point(row,col,true),b=point(nextRow,nextCol,true),c=point(row,col,false),d=point(nextRow,nextCol,false);
    rim.push(a,b,c,b,d,c);
  };
  for(let col=0;col<segments;col++){edge(rows,col+1,rows,col);edge(0,col,0,col+1);}
  for(let row=0;row<rows;row++){edge(row+1,0,row,0);edge(row,segments,row+1,segments);}
  const pigments=barkFungi[kind];
  paint(builder,top,pigments[0]);paint(builder,outer,pigments[1]);paint(builder,bottom,pigments[2]);paint(builder,rim,pigments[1]);
}

function barkFungus(kind:BarkFungus){
  return good(kind==='wood-ear'?[0,.112,.156]:[0,.057,.112],builder=>{
    barkFan(builder,kind,V(),1);
    barkFan(builder,kind,V(-.071,.031,-.002),.68);
    if(kind==='shelf-mushroom')barkFan(builder,kind,V(.024,.068,-.004),.78);
  });
}

export function woodGoodShape(spec:TimberDimensions,variant?:string,log=false):GoodShape {
  if(!Number.isFinite(spec.lengthMm)||!Number.isFinite(spec.thicknessMm)||spec.lengthMm<=0||spec.thicknessMm<=0)throw new Error('Invalid expedition timber dimensions');
  const half=spec.lengthMm/2000,radius=spec.thicknessMm/2000,curved=variant==='curved';
  const handSpacing=Math.min(half*.50,EXPEDITION_TIMBER_GRIP_OFFSET),radialSides=log?10:7;
  const paint=variant==='birch'?'#a99c7e':variant==='elm'?'#746c53':bark;
  return {...good(log?[-handSpacing,radius*.82,0]:[0,radius*.74,curved?.064:0],builder=>{
    const points=[V(-half,0,0),V(-half*.53,0,0),V(0,0,curved?.064:0),V(half*.58,0,curved?.148:0),V(half,0,curved?.148:0)];
    const sizes=log?[radius,radius,radius,radius,radius]:[radius,radius*.94,radius*.83,radius*.66,radius*.53];
    goodsTube(builder,points,sizes,paint,radialSides,'#c4a179');
    for(const [row,sign] of [[0,-1],[points.length-1,1]] as const){
      const through=points[row],endRadius=sizes[row];
      for(const ratio of [.46,.77]){
        const ring=new THREE.RingGeometry(endRadius*(ratio-.06),endRadius*ratio,radialSides);
        ring.rotateY(sign*Math.PI/2);ring.translate(through.x+sign*.0007,through.y,through.z);
        builder.add(ring,sign>0?'#a58562':'#9a7858');
      }
    }
    if(curved)goodsTube(builder,[V(.11,0,.095),V(.24,.024,.134),V(.38,.049,.262)],[radius*.57,radius*.40,radius*.20],paint,6,'#c4a179');
  }),...(log?{
    otherGrip:[handSpacing,radius*.82,0] as Point,
    // The negative-Z side of the decagonal log faces the worker at the source.
    toolContact:[-handSpacing,-radius*.22,-radius*Math.cos(Math.PI/radialSides)] as Point,
  }:{})};
}

export function expeditionGoodShape(itemId:string,variant?:string):GoodShape|null {
  switch(itemId){
    case 'forest-berry':case 'red-forest-berry':case 'blue-forest-berry':return berries(itemId);
    case 'forest-nut':return variant==='beech'?beechNut():hazelnut(false);
    case 'tree-resin':return resin();
    case 'forest-seed':{
      switch(variant){
        case 'maple-samara':return mapleSeed();
        case 'aspen-catkin':return catkin(false);
        case 'birch-catkin':return catkin(true);
        case 'hazel-seed':return hazelnut(true);
        default:return coniferCone(variant==='pine-cone');
      }
    }
    case 'mushroom':case 'conifer-mushroom':case 'hardwood-mushroom':return groundFungus(itemId);
    case 'wood-mushroom':case 'shelf-mushroom':case 'wood-ear':return barkFungus(itemId);
    default:return null;
  }
}
