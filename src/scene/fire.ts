import type {HearthCover} from './hearth-flow.ts';
import * as THREE from 'three';
import type {Resources} from './resources.ts';

export function buildFlameGeometry(){
  const sectors=12,levels=9,p:number[]=[],uv:number[]=[],indices:number[]=[];
  for(let y=0;y<=levels;y++){
    const t=y/levels,radius=Math.max(.015,Math.sin(Math.PI*(.12+.88*t))**.8)*(.56-.31*t);
    for(let j=0;j<=sectors;j++){const a=j/sectors*Math.PI*2,bend=Math.sin(t*2.5)*t*.31;p.push(Math.cos(a)*radius+bend,t*1.8,Math.sin(a)*radius*.8);uv.push(j/sectors,t);}
  }
  for(let y=0;y<levels;y++)for(let j=0;j<sectors;j++){const a=y*(sectors+1)+j,b=a+1,c=a+sectors+1,d=c+1;indices.push(a,c,b,b,c,d);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();return g;
}

/** Curved volumetric tongues, an incandescent core and a local halo; no full-screen bloom pass. */
export function createFlames(r:Resources){
  const group=new THREE.Group();group.name='r5b-luminous-translucent-flames';
  const geometry=r.geometry('r5b-curved-flame',buildFlameGeometry);
  const vertexShader=`uniform float fireTime,heat,gust,ceiling;varying vec2 vUv;varying float vPhase;
    void main(){
      vUv=uv;
      float h=uv.y;
      float phase=instanceMatrix[3].x*9.1+instanceMatrix[3].z*13.3;
      vPhase=phase;
      // A bulge climbs from the fuel before that tongue stretches and sheds its tip.
      float front=fireTime*(5.8+.96*sin(phase*3.1))+phase-h*6.3;
      float swell=sin(front)+.40*sin(1.71*front-phase);
      vec3 p=position;
      p.xz*=1.+.19*swell*smoothstep(0.,.6,h);
      p.x+=h*h*(.27*sin(front*.75+phase)+.10*cos(front*1.46));
      p.z+=h*h*(.23*cos(front*.8-phase));
      p.y*=.81+.34*heat+.23*sin(fireTime*3.6+phase-h*1.6)+.04*swell;
      p=(instanceMatrix*vec4(p,1.)).xyz;
      p.x+=h*h*(gust*.48+.14*sin(fireTime*2.9-h*4.));
      p.z+=h*h*(gust*.16+.11*sin(fireTime*3.4-h*3.));
      // Compress beneath a pot or a grate. Keep the foot buried in the coals.
      p.y=.24+(p.y-.24)*ceiling;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`;
  const flow={fireTime:{value:0},heat:{value:.5},gust:{value:0},ceiling:{value:1}};
  const material=(core:boolean)=>r.own(new THREE.ShaderMaterial({
    name:core?'r5b-incandescent-core':'r5b-transparent-amber-shell',transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:core?THREE.AdditiveBlending:THREE.NormalBlending,
    uniforms:{...flow,core:{value:core?1:0}},vertexShader,
    fragmentShader:`uniform float fireTime,core;varying vec2 vUv;varying float vPhase;
      void main(){float t=vUv.y;float rib=.82+.18*sin(vUv.x*18.85+vPhase+t*6.-fireTime*4.);float fade=smoothstep(0.,.12,t)*(1.-smoothstep(.86,1.,t));
      float alpha=fade*mix(.59,.40,core)*rib;
      vec3 amber=mix(vec3(2.5,.56,.026),vec3(1.45,.039,.004),smoothstep(.2,.9,t));
      amber*=.91+.09*cos(floor(vUv.x*12.)*2.1+vPhase);
      vec3 light=mix(amber,vec3(2.6,1.45,.32),core);gl_FragColor=vec4(light,alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }));
  const outerMaterial=material(false),coreMaterial=material(true);
  const outer=new THREE.InstancedMesh(geometry,outerMaterial,8),core=new THREE.InstancedMesh(geometry,coreMaterial,5),dummy=new THREE.Object3D();
  outer.name='eight-curved-outer-tongues';core.name='five-bright-inner-tongues';outer.renderOrder=21;core.renderOrder=20;
  for(const [mesh,count,inner] of [[outer,8,false],[core,5,true]] as const)for(let i=0;i<count;i++){
    const a=i/count*Math.PI*2,radius=inner?.10:.36;dummy.position.set(Math.cos(a)*radius,.24,Math.sin(a)*radius);
    dummy.rotation.set(0,a+.45,Math.sin(a)*.13);dummy.scale.set(inner?.28:.66,(inner?.34:.68)+(i%3)*(inner?.065:.11),inner?.28:.66);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
  }
  for(const body of [core,outer])body.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1,0),2.1);
  group.add(core,outer);
  const haloMaterial=r.own(new THREE.ShaderMaterial({name:'r5b-local-fire-halo',transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{strength:{value:.11}},vertexShader:`varying vec2 vUv;void main(){vUv=uv;vec4 center=modelViewMatrix*vec4(0.,1.25,0.,1.);center.xy+=position.xy*3.4;gl_Position=projectionMatrix*center;}`,
    fragmentShader:`varying vec2 vUv;uniform float strength;void main(){float d=length((vUv-.5)*2.);float a=exp(-d*d*4.)*(1.-smoothstep(.3,1.,d))*strength;gl_FragColor=vec4(1.,.34,.035,a);}`,
  }));
  const halo=new THREE.Mesh(r.geometry('r5b-fire-halo-quad',()=>new THREE.PlaneGeometry(1,1)),haloMaterial);halo.frustumCulled=false;halo.renderOrder=19;group.add(halo);
  let visualTime=0;
  return {group,update(time:number,night:number,reduced:boolean,burning:boolean,cover:HearthCover='open',pulse=.5,drift=0){
      if(!reduced)visualTime=time;
      group.visible=burning;
      flow.fireTime.value=visualTime;flow.heat.value=pulse;flow.gust.value=drift;
      flow.ceiling.value=cover==='pot'?.185:cover==='grill'?.53:cover==='smoker'?.42:1;
      halo.position.y=-(1-flow.ceiling.value)*.78;
      haloMaterial.uniforms.strength.value=(.04+night*.085)*(.82+pulse*.35);
    },
    stats:()=>({tongues:13,triangles:13*geometry.index!.count/3,drawCalls:3,translucent:true,localHalo:true,visualTime,
      pulse:flow.heat.value,drift:flow.gust.value,height:flow.ceiling.value}),
  };
}
