import * as THREE from 'three';
import {CAMERA_TREE_REVEAL as PROFILE} from '../content/camera.ts';

type Point={x:number;y:number;z:number};
const KEY=':how-camera-tree-reveal-v1';
const smooth=(a:number,b:number,value:number)=>{
  const t=THREE.MathUtils.clamp((value-a)/(b-a),0,1);return t*t*(3-2*t);
};

/** CPU equivalent for diagnostics/tests: the body window follows the actual
 * camera projection, not its requested orbit or an instance's root position. */
export function cameraTreeRevealCoverage(point:Point,camera:THREE.Camera,center:Point,enabled=true){
  if(!enabled)return 1;
  const world=new THREE.Vector3(point.x,point.y,point.z),eye=new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const near=smooth(PROFILE.nearClear,PROFILE.nearFull,world.distanceTo(eye));
  const view=world.applyMatrix4(camera.matrixWorldInverse),focus=new THREE.Vector3(center.x,center.y,center.z).applyMatrix4(camera.matrixWorldInverse);
  const depth=-view.z,focusDepth=-focus.z;
  if(depth<=0||focusDepth<=.1)return near;
  const scale=(camera as THREE.OrthographicCamera).isOrthographicCamera?1:focusDepth/depth;
  const radius=Math.hypot((view.x*scale-focus.x)/PROFILE.width,(view.y*scale-focus.y)/PROFILE.height);
  const body=(1-smooth(PROFILE.core,PROFILE.rim,radius))*(1-smooth(focusDepth-PROFILE.depthBefore,focusDepth+PROFILE.depthBehind,depth));
  return Math.min(near,1-(1-PROFILE.coverage)*body);
}

const fragment=`
varying vec3 vHowTreeRevealWorld;
uniform vec3 howTreeRevealCenter;
uniform float howTreeRevealEnabled;
float howTreeRevealCoverage(){
  float nearCoverage=smoothstep(${PROFILE.nearClear.toFixed(1)},${PROFILE.nearFull.toFixed(1)},distance(vHowTreeRevealWorld,cameraPosition));
  vec3 point=(viewMatrix*vec4(vHowTreeRevealWorld,1.)).xyz;
  vec3 focus=(viewMatrix*vec4(howTreeRevealCenter,1.)).xyz;
  float depth=-point.z,focusDepth=-focus.z;
  if(depth<=0.||focusDepth<=.1)return nearCoverage;
  float projectedScale=isOrthographic?1.:focusDepth/depth;
  vec2 delta=(point.xy*projectedScale-focus.xy)/vec2(${PROFILE.width.toFixed(2)},${PROFILE.height.toFixed(2)});
  float body=(1.-smoothstep(${PROFILE.core.toFixed(2)},${PROFILE.rim.toFixed(2)},length(delta)))
    *(1.-smoothstep(focusDepth-${PROFILE.depthBefore.toFixed(2)},focusDepth+${PROFILE.depthBehind.toFixed(2)},depth));
  return min(nearCoverage,mix(1.,${PROFILE.coverage.toFixed(2)},body));
}
// A fixed 4x4 screen pattern reveals the actor without transparent draw sorting
// or changing the independent physical tree-shadow pass.
float howTreeRevealDither(vec2 pixel){
  vec2 cell=mod(floor(pixel),4.);
  vec2 low=mod(cell,2.),high=floor(cell/2.);
  return (4.*mod(2.*low.x+3.*low.y,4.)+mod(2.*high.x+3.*high.y,4.)+.5)/16.;
}
`;

/** Local visible-surface reveal. It has no camera, geometry, shadow or RAF owner. */
export function createCameraTreeReveal(){
  const uniforms={center:{value:new THREE.Vector3()},enabled:{value:0}};
  type Binding={compile:THREE.Material['onBeforeCompile'];key:THREE.Material['customProgramCacheKey'];
    installed:THREE.Material['onBeforeCompile'];compiled:boolean;onDispose:()=>void};
  const bindings=new Map<THREE.MeshStandardMaterial,Binding>();
  let disposed=false;
  function release(material:THREE.MeshStandardMaterial){
    const binding=bindings.get(material);if(!binding)return;
    material.removeEventListener('dispose',binding.onDispose);
    // Later weather/lighting wrappers may still compose this hook. Do not
    // remove them; disabling the shared uniform makes our retained hook inert.
    if(material.onBeforeCompile===binding.installed){
      material.onBeforeCompile=binding.compile;material.customProgramCacheKey=binding.key;material.needsUpdate=true;
    }
    bindings.delete(material);
  }
  function bindMaterial(material:THREE.Material){
    if(disposed||!(material instanceof THREE.MeshStandardMaterial)||bindings.has(material))return;
    const compile=material.onBeforeCompile,key=material.customProgramCacheKey,oldKey=key.call(material);
    const installed:THREE.Material['onBeforeCompile']=function(this:THREE.Material,shader,renderer){
      compile.call(this,shader,renderer);
      const binding=bindings.get(material);if(disposed||!binding)return;
      shader.uniforms.howTreeRevealCenter=uniforms.center;shader.uniforms.howTreeRevealEnabled=uniforms.enabled;
      binding.compiled=true;
      if(shader.fragmentShader.includes('float howTreeRevealCoverage()'))return;
      if(!shader.vertexShader.includes('#include <project_vertex>')||!shader.fragmentShader.includes('#include <alphatest_fragment>'))
        throw new Error('Tree camera reveal shader anchors missing');
      shader.vertexShader='varying vec3 vHowTreeRevealWorld;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
        vec4 howTreeRevealWorld=vec4(transformed,1.);
        #ifdef USE_BATCHING
          howTreeRevealWorld=batchingMatrix*howTreeRevealWorld;
        #endif
        #ifdef USE_INSTANCING
          howTreeRevealWorld=instanceMatrix*howTreeRevealWorld;
        #endif
        vHowTreeRevealWorld=(modelMatrix*howTreeRevealWorld).xyz;
      `);
      shader.fragmentShader=fragment+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
        if(howTreeRevealEnabled>.5&&howTreeRevealCoverage()<howTreeRevealDither(gl_FragCoord.xy))discard;
      `);
    };
    const onDispose=()=>release(material);
    bindings.set(material,{compile,key,installed,compiled:false,onDispose});
    material.addEventListener('dispose',onDispose);material.onBeforeCompile=installed;
    material.customProgramCacheKey=()=>oldKey+KEY;material.needsUpdate=true;
  }
  return {
    bindMaterial,
    bind(root:THREE.Object3D){
      root.traverse(object=>{
        if(!(object instanceof THREE.Mesh))return;
        for(const material of Array.isArray(object.material)?object.material:[object.material])bindMaterial(material);
      });
    },
    update(center:Point,enabled=true){
      if(disposed)return;
      uniforms.center.value.set(center.x,center.y,center.z);uniforms.enabled.value=enabled?1:0;
    },
    stats:()=>({enabled:uniforms.enabled.value===1,boundMaterials:bindings.size,
      compiledMaterials:[...bindings.values()].filter(binding=>binding.compiled).length,center:uniforms.center.value.toArray()}),
    dispose(){if(disposed)return;disposed=true;uniforms.enabled.value=0;for(const material of [...bindings.keys()])release(material);},
  };
}
