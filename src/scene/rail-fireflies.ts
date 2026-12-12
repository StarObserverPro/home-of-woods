import * as THREE from 'three';
import type {Resources} from './resources.ts';
import {WOODCRAFT} from '../content/woodcraft.ts';
import {VALLEY_CLIMATE} from '../content/weather.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import type {Point} from '../content/world.ts';

type RailWeather={rain:number;snowfall:number;snow:number;warmth:number;wind:number};

/** A pair of answering choruses along the actual wood-store rails. The six
 * pairs are a single draw. No shadow casters, point lights or timers. */
export function createRailFireflies(r:Resources,floor:number){
  const {x,z,halfX,halfZ,railWidth,railHeight}=WOODCRAFT;
  const xyz:number[]=[],uv:number[]=[],indices:number[]=[],seeds:number[]=[];
  // Odd and even members perch on different rails. Interleave the two
  // ends so the five visible in the small setting span the same footprint.
  for(const [i,t] of [0,-.84,.76,-.48,.42,.19].entries())for(let side=0;side<2;side++){
    const seed=2*i+side,start=seed*4;
    const px=side?t*halfX:-halfX-railWidth*.5;
    const pz=side?halfZ+railWidth*.5:t*halfZ;
    for(let j=0;j<4;j++){
      xyz.push(px,railHeight+.15+.07*Math.sin(seed*1.6),pz);
      uv.push(j===0||j===3?-1:1,j<2?-1:1);
      seeds.push(seed);
    }
    indices.push(start,start+1,start+2,start,start+2,start+3);
  }
  const geometry=r.own(new THREE.BufferGeometry());
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('seed',new THREE.Float32BufferAttribute(seeds,1));
  geometry.setIndex(indices);
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1,0),Math.hypot(halfX,halfZ)+2.5);
  const uniforms={
    age:{value:0},walk:{value:new THREE.Vector2()},visibility:{value:0},motion:{value:0},
  };
  const material=r.own(new THREE.ShaderMaterial({
    name:'woodcraft-rail-fireflies',uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`attribute float seed;
      uniform vec2 walk;
      uniform float age, visibility, motion;
      varying vec2 local;
      varying float glint;
      void main(){
        float s=seed*2.39996;
        float t=age*(.53+.18*cos(s));
        float nearFoot=motion*(1.-smoothstep(.38,2.95,length(position.xz-walk)));
        float rise=.5+.5*sin(t+s);
        vec3 p=position;
        p.y+=.07+.46*rise*rise+nearFoot*(.72+.3*cos(s));
        p.xz+=vec2(sin(t+s),cos(t*1.6-s))*(.16+.37*rise);
        p.xz+=(p.xz-walk)*nearFoot*.46;
        float reply=sin(age*1.78-floor(seed*.5)*.94-mod(seed,2.)*2.32);
        glint=visibility*mix(.74,.22+.78*smoothstep(-.25,.96,reply),motion);
        glint=max(glint,visibility*nearFoot*.85);
        local=uv;
        vec4 centre=modelViewMatrix*vec4(p,1.);
        centre.xy+=uv*(.22+.10*glint);
        gl_Position=projectionMatrix*centre;
      }`,
    fragmentShader:`varying vec2 local;
      varying float glint;
      void main(){
        float d=dot(local,local);
        float core=1.-smoothstep(.005,.048,d);
        float halo=exp(-d*4.9)*(1.-smoothstep(.4,1.,d));
        gl_FragColor=vec4(mix(vec3(.38,.91,.13),vec3(1.68,1.82,.70),core),glint*(.35*halo+.77*core));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='woodcraft-rail:fireflies';mesh.position.set(x,floor,z);
  mesh.visible=false;mesh.raycast=()=>{};
  let mode:WhimsyMode='full';
  return {
    mesh,
    setWhimsyMode(value:WhimsyMode){mode=value;},
    update(player?:Point,age=0,night=0,weather?:RailWeather,reducedMotion=false){
      mesh.visible=false;
      if(!player||!weather||mode==='off'||night<=.34||weather.snowfall>0||weather.snow>.1||
        weather.rain>=.38||weather.warmth<VALLEY_CLIMATE.freeze||weather.wind>.83)return;
      const dx=player.x-x,dz=player.z-z,d2=dx*dx+dz*dz;
      if(d2>32*32)return;
      const quiet=reducedMotion||mode==='simple';
      geometry.setDrawRange(0,(quiet?5:12)*6);
      uniforms.walk.value.set(dx,dz);
      uniforms.age.value=reducedMotion?0:age;
      uniforms.motion.value=reducedMotion?0:1;
      uniforms.visibility.value=THREE.MathUtils.smoothstep(night,.34,.84)*
        (1-THREE.MathUtils.smoothstep(d2,22*22,32*32))*(1-weather.rain*2);
      mesh.visible=true;
    },
    stats:()=>({visible:mesh.visible,count:mesh.visible?geometry.drawRange.count/6:0}),
  };
}
