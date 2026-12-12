import * as THREE from 'three';

export type SoilFungus = 'mushroom'|'conifer-mushroom'|'hardwood-mushroom';
export type CapFootprint = {x:number;z:number;dx:number;dz:number;height:number;radius:number;foot:number};

// Shoulder, rim and crown share the stipe's last ring. The smaller button
// emerges beside it, leans away and has a more tightly rolled margin.
const species = {
  'conifer-mushroom':{brim:.162,lift:.21,dome:.16,edge:'#ffa958',skin:'#a74122',top:'#e77735',bud:'#e19043',phase:1.4},
  'hardwood-mushroom':{brim:.184,lift:.226,dome:.095,edge:'#ffe9a0',skin:'#dc7024',top:'#ffb73d',bud:'#ffc95b',phase:3.3},
  mushroom:{brim:.173,lift:.215,dome:.126,edge:'#ffd18b',skin:'#c44322',top:'#fe8042',bud:'#eb9d44',phase:.4},
};

// Close the palm over the near shoulder. A target down the middle of the
// stem would send the forearm through the cap during a vertical reach.
export function mushroomGrip(kind:SoilFungus){
  const s=species[kind],r=s.brim*.56;
  const ripple=Math.sin(Math.PI*3+s.phase)*.043+Math.cos(Math.PI*5-s.phase)*.019;
  const tilt=(-Math.cos(s.phase)*.099-Math.sin(s.phase)*(kind==='hardwood-mushroom'?.079:.041))*r*.94;
  return [.043*1.08-r*(1+.94*ripple),s.lift+s.dome*.851+tilt,-.013*1.08] as const;
}

export function mushroomGeometry(kind:SoilFungus,compact=false){
  const s=species[kind],positions:number[]=[],colours:number[]=[],indices:number[]=[];
  const footprints:CapFootprint[]=[];
  const gold=kind==='hardwood-mushroom';
  function grow(button:boolean){
    const sides=compact?(button?7:9):(button?12:20);
    const x=button?-.118:0,z=button?.053:0,dx=button?-.066:.043,dz=button?.013:-.013;
    const r=s.brim*(button?.53:1),h=s.lift*(button?.52:1),d=s.dome*(button?.72:1);
    const foot=button?.031:kind==='conifer-mushroom'?.064:.052;
    const phase=s.phase+(button?1.8:0);
    footprints.push({x,z,dx,dz,height:h+d*.32,radius:r,foot});
    // One indexed surface from basal pole through ridged gills to the apex.
    let previous=0,pole=true;
    function ring(radius:number,y:number,shift:number,tone:string,cap=0,flute=false) {
      const start=positions.length/3,colour=new THREE.Color(tone);
      for(let i=0;i<(radius?sides:1);i++){
        const a=i*Math.PI*2/sides, ripple=Math.sin(3*a+phase)*.043+Math.cos(5*a-phase)*.019;
        const mound=radius*(1+ripple*cap), ridge=flute&&!compact&&i%2;
        const tilt=(Math.cos(a+phase)*.099+Math.sin(3*a-phase)*(gold?.079:.041))*radius*cap;
        positions.push(x+dx*shift+Math.cos(a)*mound,y+tilt-(ridge?.006:0),
          z+dz*shift+Math.sin(a)*mound*(1-.085*cap));
        const glaze=cap&&!flute?.105*Math.cos(a*2+phase)+.058*Math.sin(a*7+phase):0;
        const shade=radius?(ridge?.68:1)+ripple*.95+glaze:1;
        colours.push(colour.r*shade,colour.g*shade,colour.b*shade);
      }
      if(start)for(let i=0;i<sides;i++){
        const j=(i+1)%sides;
        if(pole)indices.push(previous,start+i,start+j);
        else if(!radius)indices.push(previous+i,start,previous+j);
        else indices.push(previous+i,start+i,previous+j,previous+j,start+i,start+j);
      }
      pole=!radius;previous=start;
    }
    ring(0,0,0,'#875134');
    ring(foot*.87,0,0,'#966748');
    if(!compact)ring(foot,h*.21,.09,'#dfb67e');
    ring(foot*.64,h*.60,.7,'#ffebbe');
    ring(foot*.52,h*.85,.98,'#b58051');
    if(!compact)ring(r*.51,h*.91,1,'#fbd392',1,true);
    ring(r*.91,h*.98,1,'#ffe7ae',1,true);
    ring(r,h+d*.06,1,s.edge,1);
    if(!compact)ring(r*.985,h+d*.23,1,button?s.bud:s.skin,1);
    ring(r*(button?.79:.74),h+d*.69,1.06,button?s.bud:s.top,1);
    if(!compact){
      ring(r*.56,h+d*.851,1.08,button?'#ffcf82':s.top,.94);
      ring(r*.34,h+d*.962,1.12,button?'#ffd78a':gold?'#ffa837':kind==='mushroom'?'#ff9147':'#ed8841',.8);
    }
    ring(0,h+d*(gold&&!button?.81:1),1.19,button?'#ffde91':gold?s.skin:s.top);
  }
  grow(false);grow(true);
  // A low clod binds the two bases even after the cluster leaves the soil.
  // Its buried edge is flush with both basal rings.
  const first=positions.length/3;
  for(const [radius,y] of [[.86,.001],[1,.015],[.72,.031]]){
    for(let i=0;i<9;i++){
      const a=i*Math.PI*2/9,x=Math.cos(a)*radius*.103;
      positions.push(-.068+x,y,.029-x*.45+Math.sin(a)*radius*.043);
      colours.push(.22+y*2,.098+y,.038+y);
    }
  }
  for(let i=0;i<9;i++){
    const a=first+i,b=first+(i+1)%9;
    for(const j of [0,9])indices.push(a+j,a+j+9,b+j,b+j,a+j+9,b+j+9);
    if(i>0&&i<8)indices.push(first,a,b,first+18,b+18,a+18);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  g.userData.caps=footprints;
  return g;
}
