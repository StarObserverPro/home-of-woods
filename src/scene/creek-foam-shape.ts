import { CREEK_FOAM, CREEK_FOAM_CLUSTER as CLUSTER } from '../content/creek-foam.ts';

const modulo = (value: number, divisor: number) => ((value % divisor) + divisor) % divisor;
const smooth = (a: number, b: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Absolute Jacobian bounds of the broad warp, including anisotropic/grazing
// pixels. A scalar multiplier would miss the x-to-y footprint contribution.
const warpFootprint = [1 + CLUSTER.broadWarpAcross * 1.1, CLUSTER.broadWarpAcross * 3.2 + CLUSTER.broadShear,
  CLUSTER.broadWarpAlong * 3.6, 1 + CLUSTER.broadWarpAlong * .8] as const;

/** Pulse identity is constant along a characteristic, including arbitrary seeks. */
export function foamClusterIdentity(seed: number, pulse: number) {
  const code = modulo(Math.floor(seed * 17) + pulse, CLUSTER.shapes.length * 2);
  return { variant: code % CLUSTER.shapes.length, mirrored: code >= CLUSTER.shapes.length };
}

/** CPU diagnostic of the same authored lobes used by the fragment material. */
export function sampleFoamCluster(lateral: number, local: number, seed: number, pulse: number,
  footprintX = 0, footprintY = footprintX) {
  const identity = foamClusterIdentity(seed, pulse), x = identity.mirrored ? -lateral : lateral;
  const warpedX = x + CLUSTER.broadWarpAcross * Math.sin(local * 3.2 + x * 1.1 + seed * 6.28) + CLUSTER.broadShear * local;
  const warpedY = local + CLUSTER.broadWarpAlong * Math.sin(x * 3.6 - local * .8 + seed * 5);
  const sourceX = Math.max(1e-4, footprintX), sourceY = Math.max(1e-4, footprintY);
  const fx = warpFootprint[0] * sourceX + warpFootprint[1] * sourceY, fy = warpFootprint[2] * sourceX + warpFootprint[3] * sourceY;
  let coverage = 0;
  for (const [cx, cy, rx, ry] of CLUSTER.shapes[identity.variant]) {
    const radius = Math.hypot((warpedX - cx) / rx, (warpedY - cy) / ry);
    const filter = Math.min(CLUSTER.maximumFilterWidth, Math.max(CLUSTER.edgeSoftness, .75 * Math.max(fx / rx, fy / ry)));
    const resolved = smooth(CLUSTER.unresolvedRadiusPixels, CLUSTER.resolvedRadiusPixels, Math.min(rx / fx, ry / fy));
    coverage = Math.max(coverage, (1 - smooth(1 - filter, 1 + filter, radius)) * resolved);
  }
  return coverage * (1 - smooth(...CLUSTER.lateralFade, Math.abs(lateral)))
    * (1 - smooth(...CLUSTER.longitudinalFade, Math.abs(local)));
}

/** Coordinates follow emission time; no world-space or independently moving noise. */
export function foamClusterCoordinates(seconds: number, travelTime: number, phase: number, period: number) {
  const emitted = (seconds + phase - travelTime) / period;
  return { pulse: Math.floor(emitted), local: (modulo(emitted, 1) - .5) / CREEK_FOAM.pulseHalfWidth };
}

const glsl = (value: number) => Number.isInteger(value) ? `${value}.0` : String(value);
const vec = (values: readonly number[]) => `vec${values.length}(${values.map(glsl).join(',')})`;

// Generate constants from the authored table; the diagnostics and shader cannot
// silently acquire different positions/radii when the clay shapes are adjusted.
export const CREEK_FOAM_CLUSTER_GLSL = `
float foamClusterLobe(vec2 p, vec4 lobe, vec2 footprint) {
  float radius=length((p-lobe.xy)/lobe.zw);
  vec2 relativePixel=footprint/lobe.zw;
  float edge=min(${glsl(CLUSTER.maximumFilterWidth)},max(${glsl(CLUSTER.edgeSoftness)},max(relativePixel.x,relativePixel.y)*.75));
  float radiusPixels=min(lobe.z/footprint.x,lobe.w/footprint.y);
  float resolved=smoothstep(${glsl(CLUSTER.unresolvedRadiusPixels)},${glsl(CLUSTER.resolvedRadiusPixels)},radiusPixels);
  return (1.-smoothstep(1.-edge,1.+edge,radius))*resolved;
}
float foamClusterCoverage(vec2 p, float seed, float pulse, vec2 footprint) {
  float code=mod(floor(seed*17.)+pulse,${glsl(CLUSTER.shapes.length * 2)});
  if(code>=${glsl(CLUSTER.shapes.length)})p.x=-p.x;
  vec2 bounded=p;
  p+=vec2(${glsl(CLUSTER.broadWarpAcross)}*sin(bounded.y*3.2+bounded.x*1.1+seed*6.28)+${glsl(CLUSTER.broadShear)}*bounded.y,
    ${glsl(CLUSTER.broadWarpAlong)}*sin(bounded.x*3.6-bounded.y*.8+seed*5.));
  footprint=vec2(dot(${vec(warpFootprint.slice(0, 2))},footprint),dot(${vec(warpFootprint.slice(2))},footprint));
  float variant=mod(code,${glsl(CLUSTER.shapes.length)});
  float coverage=0.;
  ${CLUSTER.shapes.map((shape, i) => `${i === 0 ? 'if' : 'else if'}(variant<${glsl(i + .5)}) {
    ${shape.map(lobe => `coverage=max(coverage,foamClusterLobe(p,${vec(lobe)},footprint));`).join('\n    ')}
  }`).join('\n  ')}
  return coverage*(1.-smoothstep(${CLUSTER.lateralFade.map(glsl).join(',')},abs(bounded.x)))
    *(1.-smoothstep(${CLUSTER.longitudinalFade.map(glsl).join(',')},abs(bounded.y)));
}`;
