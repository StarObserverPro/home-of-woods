import * as THREE from 'three';
import {RIVER_KNOTS} from '../content/world.ts';
import {CREEK_SURFACE, CREEK_WAVES} from '../content/creek-surface.ts';

export const CREEK_DEBUG_MODES = {final: 0, normals: 1, crest: 2, foam: 3, flow: 4} as const;
export type CreekDebugMode = keyof typeof CREEK_DEBUG_MODES;

const segments = RIVER_KNOTS.slice(0, -1).map((a, i) => {
  const b = RIVER_KNOTS[i + 1], slope = (b.x - a.x) / (b.z - a.z);
  return {x: a.x, z: a.z, end: b.z, slope, stretch: Math.hypot(1, slope), arc: 0};
});
for (let i = 1; i < segments.length; i++) {
  const previous = segments[i - 1];
  segments[i].arc = previous.arc + (previous.end - previous.z) * previous.stretch;
}
const last = segments[segments.length - 1];
const endArc = last.arc + (last.end - last.z) * last.stretch;

/** The authoritative polyline sets flow direction; no separately animated UV map. */
function coordinates(x: number, z: number) {
  if (z < -150) {
    const d = -150 - z, bend = 48 * (1 - Math.cos(Math.min(d, 550) / 135));
    const slope = segments[0].slope - (d < 550 ? 48 / 135 * Math.sin(d / 135) : 0);
    return {u: x - (180 - d * segments[0].slope + bend), s: (z + 150) * segments[0].stretch,
      slope, stretch: segments[0].stretch};
  }
  if (z > 150) {
    const d = z - 150, bend = 78 * (1 - Math.cos(Math.min(d, 650) / 145));
    const slope = last.slope + (d < 650 ? 78 / 145 * Math.sin(d / 145) : 0);
    return {u: x - (-135 + d * last.slope + bend), s: endArc + d * last.stretch,
      slope, stretch: last.stretch};
  }
  const segment = segments.find(s => z < s.end) ?? last;
  const center = segment.x + (z - segment.z) * segment.slope;
  return {u: x - center, s: segment.arc + (z - segment.z) * segment.stretch,
    slope: segment.slope, stretch: segment.stretch};
}

function fade(value: number, start: number, end: number) {
  const t = THREE.MathUtils.clamp((Math.abs(value) - start) / (end - start), 0, 1);
  return {value: 1 - t * t * (3 - 2 * t), derivative: -Math.sign(value) * 6 * t * (1 - t) / (end - start)};
}

/** Macro displacement only. The sub-centimetre bands deliberately affect normals only. */
export function sampleCreekWave(x: number, z: number, time: number) {
  const c = coordinates(x, z), shore = fade(c.u, CREEK_SURFACE.shoreFadeStart, CREEK_SURFACE.shoreFadeEnd);
  const reach = fade(z, CREEK_SURFACE.geometryFadeStart, CREEK_SURFACE.geometryFadeEnd);
  if (reach.value === 0 || shore.value === 0) return {height: 0, dx: 0, dz: 0};
  const warpPhase = c.u * .63 + c.s * .19 - time * .24;
  const warp = .48 * Math.sin(warpPhase), warpU = .48 * .63 * Math.cos(warpPhase), warpS = .48 * .19 * Math.cos(warpPhase);
  let h = 0, du = 0, ds = 0;
  for (const wave of CREEK_WAVES) {
    if (!wave.macro) continue;
    const k = Math.PI * 2 / wave.wavelength;
    const p = k * (wave.across * c.u + wave.downstream * (c.s - wave.speed * time)) + wave.phase + warp;
    h += wave.amplitude * Math.sin(p);
    du += wave.amplitude * Math.cos(p) * (k * wave.across + warpU);
    ds += wave.amplitude * Math.cos(p) * (k * wave.downstream + warpS);
  }
  return {
    height: h * shore.value * reach.value,
    dx: (du * shore.value + h * shore.derivative) * reach.value,
    dz: ((-c.slope * du + c.stretch * ds) * shore.value - h * c.slope * shore.derivative) * reach.value + h * shore.value * reach.derivative,
  };
}

type StripRow = {z: number; left: THREE.Vector3; right: THREE.Vector3; leftUv: THREE.Vector2; rightUv: THREE.Vector2};

/** Subdivide the existing strip, retaining its exact piecewise-linear boundary and base heights. */
export function buildCreekSurfaceGeometry(source: THREE.BufferGeometry) {
  const positions = source.getAttribute('position'), uv = source.getAttribute('uv');
  const byZ = new Map<number, number[]>();
  for (let i = 0; i < positions.count; i++) {
    const z = positions.getZ(i), row = byZ.get(z) ?? [];
    row.push(i); byZ.set(z, row);
  }
  const sourceRows: StripRow[] = [...byZ].sort(([a], [b]) => a - b).map(([z, ids]) => {
    ids.sort((a, b) => positions.getX(a) - positions.getX(b));
    const left = ids[0], right = ids[ids.length - 1];
    return {z, left: new THREE.Vector3().fromBufferAttribute(positions, left), right: new THREE.Vector3().fromBufferAttribute(positions, right),
      leftUv: new THREE.Vector2(uv.getX(left), uv.getY(left)), rightUv: new THREE.Vector2(uv.getX(right), uv.getY(right))};
  });
  if (sourceRows.length < 2) throw Error('Creek surface requires an ordered river strip');
  const near = sourceRows[0].z >= -150 && sourceRows[sourceRows.length - 1].z <= 150;
  const across = near ? CREEK_SURFACE.transverseSegments : 1;
  const rows: StripRow[] = [sourceRows[0]];
  for (let i = 1; i < sourceRows.length; i++) {
    const a = sourceRows[i - 1], b = sourceRows[i];
    const length = a.left.distanceTo(b.left);
    const subdivisions = near ? Math.max(1, Math.ceil(length / CREEK_SURFACE.longitudinalSpacing)) : 1;
    for (let n = 1; n <= subdivisions; n++) {
      const t = n / subdivisions;
      rows.push({z: THREE.MathUtils.lerp(a.z, b.z, t), left: a.left.clone().lerp(b.left, t), right: a.right.clone().lerp(b.right, t),
        leftUv: a.leftUv.clone().lerp(b.leftUv, t), rightUv: a.rightUv.clone().lerp(b.rightUv, t)});
    }
  }
  const output: number[] = [], texcoords: number[] = [], indices: number[] = [];
  const point = new THREE.Vector3(), texcoord = new THREE.Vector2();
  rows.forEach((row, i) => {
    for (let j = 0; j <= across; j++) {
      point.copy(row.left).lerp(row.right, j / across); point.toArray(output, output.length);
      texcoord.copy(row.leftUv).lerp(row.rightUv, j / across); texcoord.toArray(texcoords, texcoords.length);
      if (i && j) {
        const d = i * (across + 1) + j, c = d - 1, b = d - across - 1, a = b - 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(output, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(texcoords, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  // Vertex displacement is bounded; keep the actual water in the culling volume.
  geometry.boundingBox!.min.y -= .05; geometry.boundingBox!.max.y += .05;
  geometry.boundingSphere!.radius += .05;
  geometry.userData = {kind: 'river-wave-strip', displaced: near, sourceRows: sourceRows.length, rows: rows.length, triangles: indices.length / 3};
  return geometry;
}

const gl = (n: number) => Number(n.toFixed(10)).toString().includes('.') ? Number(n.toFixed(10)).toString() : `${n.toFixed(0)}.`;
const riverCoordinates = `
// vec4(across, downstream arclength, dx/dz, ds/dz).
vec4 creekCoordinates(vec2 p) {
  float z=p.y;
  if(z< -150.) {
    float d=-150.-z;
    float bend=48.*(1.-cos(min(d,550.)/135.));
    float slope=${gl(segments[0].slope)}-step(d,550.)*48./135.*sin(d/135.);
    return vec4(p.x-(180.-d*${gl(segments[0].slope)}+bend),(z+150.)*${gl(segments[0].stretch)},slope,${gl(segments[0].stretch)});
  }
  ${segments.map(s => `if(z<${gl(s.end)}) {float center=${gl(s.x)}+(z-(${gl(s.z)}))*${gl(s.slope)}; return vec4(p.x-center,${gl(s.arc)}+(z-(${gl(s.z)}))*${gl(s.stretch)},${gl(s.slope)},${gl(s.stretch)});}`).join('\n  ')}
  float d=z-150.;
  float bend=78.*(1.-cos(min(d,650.)/145.));
  float slope=${gl(last.slope)}+step(d,650.)*78./145.*sin(d/145.);
  return vec4(p.x-(-135.+d*${gl(last.slope)}+bend),${gl(endArc)}+d*${gl(last.stretch)},slope,${gl(last.stretch)});
}
vec2 creekFade(float p,float a,float b) {
  float t=clamp((abs(p)-a)/(b-a),0.,1.);
  return vec2(1.-t*t*(3.-2.*t),-sign(p)*6.*t*(1.-t)/(b-a));
}
`;

const waveBlock = (macro: boolean, filter: boolean) => CREEK_WAVES.filter(w => w.macro === macro).map(w => {
  const k = Math.PI * 2 / w.wavelength;
  return `{
    float phase=${gl(k)}*(${gl(w.across)}*c.x+${gl(w.downstream)}*(c.y-${gl(w.speed)}*time))+${gl(w.phase)}+warp;
    float weight=${filter ? '1.-smoothstep(.7,2.8,fwidth(phase))' : '1.'};
    h+=${gl(w.amplitude)}*sin(phase)*weight;
    gradient+=${gl(w.amplitude)}*cos(phase)*weight*(vec2(${gl(k * w.across)},${gl(k * w.downstream)})+warpGradient);
  }`;
}).join('\n');

const sharedWaves = `
${riverCoordinates}
vec3 creekMacro(vec2 p) {
  vec4 c=creekCoordinates(p);
  float warpPhase=c.x*.63+c.y*.19-time*.24;
  float warp=.48*sin(warpPhase);
  vec2 warpGradient=.48*cos(warpPhase)*vec2(.63,.19);
  float h=0.;vec2 gradient=vec2(0.);
  ${waveBlock(true, false)}
  vec2 shore=creekFade(c.x,${gl(CREEK_SURFACE.shoreFadeStart)},${gl(CREEK_SURFACE.shoreFadeEnd)});
  vec2 reach=creekFade(p.y,${gl(CREEK_SURFACE.geometryFadeStart)},${gl(CREEK_SURFACE.geometryFadeEnd)});
  vec2 worldGradient=vec2(gradient.x,-c.z*gradient.x+c.w*gradient.y);
  worldGradient=(worldGradient*shore.x+h*shore.y*vec2(1.,-c.z))*reach.x+vec2(0.,h*shore.x*reach.y);
  return vec3(h*shore.x*reach.x,worldGradient);
}
`;

/** Shared by surface and attached foam so their contact height cannot drift. */
export const CREEK_WAVE_GLSL = sharedWaves;

export function createCreekShader() {
  return {
    name: 'Flow-aligned creek waves',
    uniforms: {color: {value: new THREE.Color()}, tDiffuse: {value: null}, textureMatrix: {value: new THREE.Matrix4()},
      time: {value: 0}, day: {value: 1}, hasReflection: {value: 1}, debugMode: {value: 0},
      sunDirection: {value: new THREE.Vector3(0, 1, 0)}, sunColor: {value: new THREE.Color(1, 1, 1)}, sunIntensity: {value: 0}},
    vertexShader: `
uniform mat4 textureMatrix;
uniform float time;
varying vec4 reflectionUv;
varying vec3 w;
varying vec2 riverUv;
varying vec2 baseSlope;
${sharedWaves}
void main() {
  vec4 world=modelMatrix*vec4(position,1.);
  vec3 baseNormal=normalize(mat3(modelMatrix)*normal);
  baseSlope=-baseNormal.xz/max(.001,baseNormal.y);
  vec3 wave=creekMacro(world.xz);
  world.y+=wave.x;
  w=world.xyz;riverUv=uv;
  reflectionUv=textureMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*viewMatrix*world;
}`,
    fragmentShader: `
uniform sampler2D tDiffuse;
uniform float time,day,hasReflection,debugMode;
uniform vec3 sunDirection,sunColor;
uniform float sunIntensity;
varying vec4 reflectionUv;
varying vec3 w;
varying vec2 riverUv;
varying vec2 baseSlope;
${sharedWaves}
float creekNoise(vec2 p) {
  return .5+.25*sin(p.x*1.71+sin(p.y*.73))+.25*sin(p.y*2.17+sin(p.x*.91));
}
float creekGgx(float normalHalf,float alphaSquared) {
  float denominator=normalHalf*normalHalf*(alphaSquared-1.)+1.;
  return alphaSquared/(3.14159265*denominator*denominator);
}
void main() {
  vec4 c=creekCoordinates(w.xz);
  vec3 macro=creekMacro(w.xz);
  float warpPhase=c.x*.63+c.y*.19-time*.24;
  float warp=.48*sin(warpPhase);
  vec2 warpGradient=.48*cos(warpPhase)*vec2(.63,.19);
  float h=0.;vec2 gradient=vec2(0.);
  ${waveBlock(false, true)}
  vec2 microGradient=vec2(gradient.x,-c.z*gradient.x+c.w*gradient.y);
  // At great distance only the broad field survives the pixel footprint.
  float macroResolution=1.-smoothstep(.6,2.2,max(length(dFdx(w.xz)),length(dFdy(w.xz))));
  vec2 fineSlope=microGradient*(.45+.55*creekFade(c.x,3.55,4.5).x);
  vec2 slope=baseSlope+macro.yz*macroResolution+fineSlope;
  vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 viewDirection=normalize(cameraPosition-w);
  float fresnel=.0204+.9796*pow(1.-clamp(dot(normal,viewDirection),0.,1.),5.);
  vec3 deltaNormal=mat3(viewMatrix)*(normal-vec3(0.,1.,0.));
  vec4 q=reflectionUv;
  q.xy+=clamp(deltaNormal.xy*.020,vec2(-.007),vec2(.007))*q.w;
  vec2 reflectionPoint=clamp(q.xy/max(q.w,.0001),vec2(.002),vec2(.998));
  vec3 reflected=texture2D(tDiffuse,reflectionPoint).rgb;
  float across=abs(riverUv.x*2.-1.);
  vec3 deep=mix(vec3(.012,.052,.083),vec3(.035,.24,.25),day);
  vec3 shallow=mix(vec3(.035,.1,.14),vec3(.15,.49,.40),day);
  vec3 base=mix(deep,shallow,pow(across,2.)*.8);
  float softRidge=clamp(.5+macro.x*7.+slope.y*.35,0.,1.);
  base*=.96+.08*softRidge;
  // Read the same sky light as the scene. Subtract the undeformed surface's
  // response so waves gain restrained directional relief without lifting the whole river.
  vec3 lightDirection=sunDirection*inversesqrt(max(dot(sunDirection,sunDirection),.0001));
  float lightStrength=clamp(sunIntensity*.45,0.,1.);
  vec3 referenceNormal=normalize(vec3(-baseSlope.x,1.,-baseSlope.y));
  // Water-body illumination averages the smallest wrinkles; reflection and
  // highlights still resolve the complete normal above.
  vec2 bodySlope=baseSlope+macro.yz*macroResolution+fineSlope*.2;
  vec3 bodyNormal=normalize(vec3(-bodySlope.x,1.,-bodySlope.y));
  float facetLighting=clamp((dot(bodyNormal,lightDirection)-dot(referenceNormal,lightDirection))*1.8,-.12,.12);
  base*=vec3(1.)+sunColor*(facetLighting*lightStrength);
  // Preserve the accepted stylised reflection balance; Fresnel responds to the actual surface normal.
  vec3 water=mix(base,reflected,hasReflection*(.29+.47*fresnel));
  // A broad, capped highlight uses that same normal and light. Only the extra
  // response above the flat surface is added; reflected sky remains the dominant specular cue.
  vec3 halfSum=lightDirection+viewDirection;
  vec3 halfDirection=halfSum*inversesqrt(max(dot(halfSum,halfSum),.0001));
  float normalHalf=clamp(dot(normal,halfDirection),0.,1.);
  float referenceHalf=clamp(dot(referenceNormal,halfDirection),0.,1.);
  vec3 normalDx=dFdx(normal),normalDy=dFdy(normal);
  float alphaSquared=.09+min(.12,dot(normalDx,normalDx)+dot(normalDy,normalDy));
  float extraLobe=max(0.,creekGgx(normalHalf,alphaSquared)-creekGgx(referenceHalf,alphaSquared));
  float halfFresnel=.0204+.9796*pow(1.-clamp(dot(viewDirection,halfDirection),0.,1.),5.);
  float broadHighlight=min(.012,extraLobe*halfFresnel*clamp(dot(normal,lightDirection),0.,1.)*lightStrength*.08);
  water+=sunColor*broadHighlight;
  // Only steep resolved crests carry sparse aeration. Stone wakes are owned by creek-rapids.
  float crest=smoothstep(.115,.23,length(macro.yz))*smoothstep(.008,.034,macro.x);
  float crestBreakup=creekNoise(vec2(c.x*3.1,(c.y-time*1.04)*1.9));
  float foam=crest*smoothstep(.72,.93,crestBreakup)*.18*macroResolution;
  water=mix(water,vec3(.68,.82,.76)*(.28+.72*day),foam);
  if(debugMode>.5&&debugMode<1.5)water=normal*.5+.5;
  else if(debugMode<2.5&&debugMode>1.5)water=vec3(crest);
  else if(debugMode<3.5&&debugMode>2.5)water=vec3(foam);
  else if(debugMode>3.5)water=vec3(.5+.5*c.z/c.w,.5+.5/c.w,.35+.2*sin((c.y-time)*2.));
  gl_FragColor=vec4(water,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  };
}
