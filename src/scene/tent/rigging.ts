import * as THREE from 'three';

export type TentTiePoint = readonly [number, number, number];
export type TentCatenaryOptions = {
  /** (H / w) / horizontalSpan: horizontal tension divided by rope weight per
   * length and span. Larger values pull the rope straighter. */
  tensionRatio?: number;
  segments?: number;
  radialSegments?: number;
};

const sinhc = (x: number) => Math.abs(x) < 1e-4
  ? 1 + x * x / 6 + x ** 4 / 120 : Math.sinh(x) / x;

/** A static uniform rope under gravity, in the vertical plane of its anchors.
 * y = a cosh((x - x0) / a) + c, with a = H / w. Both unequal-height endpoint
 * conditions are solved analytically; no guessed midpoint or spline is used.
 * The chord-relative form avoids subtracting two large cosh values when taut.
 * Derivation/reference: https://uuuuuu.lassp.cornell.edu/sites/default/files/lec14.pdf
 * Ground clearance belongs to the caller's terrain/attachment contract. */
export function tentCatenary(start: TentTiePoint, end: TentTiePoint, options: TentCatenaryOptions = {}) {
  if (![...start, ...end].every(Number.isFinite)) throw new RangeError('Tent rope anchors must be finite');
  const ratio = options.tensionRatio ?? 12, segments = options.segments ?? 24;
  if (!Number.isFinite(ratio) || ratio < .025) throw new RangeError('Tent rope tensionRatio must be finite and at least .025');
  if (!Number.isInteger(segments) || segments < 2 || segments > 256) throw new RangeError('Tent rope segments must be an integer from 2 to 256');
  const from = new THREE.Vector3(...start), to = new THREE.Vector3(...end), delta = to.clone().sub(from);
  const horizontalSpan = Math.hypot(delta.x, delta.z), chordLength = delta.length();
  // A vertical taut tie has no horizontal force component. Do not invent a
  // sideways loop (or divide by zero) for vertical/coincident attachment data.
  const straight = horizontalSpan <= Math.max(1, chordLength) * 1e-10;
  const q = .5 / ratio, k = sinhc(q), sinhM = straight ? 0 : delta.y / horizontalSpan / k;
  const coshM = Math.hypot(1, sinhM), m = Math.asinh(sinhM);
  const offset = (t: number) => {
    if (straight || t <= 0 || t >= 1) return 0;
    const z = 2 * t - 1;
    return -horizontalSpan * coshM * q * t * (1 - t) * sinhc(q * t) * sinhc(q * (1 - t))
      + delta.y * .5 * z * (sinhc(q * z) / k - 1);
  };
  class CatenaryCurve extends THREE.Curve<THREE.Vector3> {
    constructor() { super(); }
    getPoint(t: number, target = new THREE.Vector3()) {
      if (t <= 0) return target.copy(from);
      if (t >= 1) return target.copy(to);
      target.copy(from).addScaledVector(delta, t); target.y += offset(t); return target;
    }
    getTangent(t: number, target = new THREE.Vector3()) {
      if (straight) return chordLength ? target.copy(delta).normalize() : target.set(0, 1, 0);
      const v = q * (2 * THREE.MathUtils.clamp(t, 0, 1) - 1);
      return target.set(delta.x, horizontalSpan * (sinhM * Math.cosh(v) + coshM * Math.sinh(v)), delta.z).normalize();
    }
  }
  const curve = new CatenaryCurve();
  curve.arcLengthDivisions = Math.max(96, segments * 4);
  const maxSagAt = straight ? .5 : THREE.MathUtils.clamp((Math.asinh(delta.y / horizontalSpan) - m + q) / (2 * q), 0, 1);
  return {
    points: Array.from({ length: segments + 1 }, (_, i) => curve.getPoint(i / segments)),
    curve, horizontalSpan, chordLength,
    length: straight ? chordLength : Math.hypot(horizontalSpan * k, delta.y),
    maxSag: Math.max(0, -offset(maxSagAt)),
    tensionLength: straight ? 0 : horizontalSpan * ratio,
    mode: straight ? 'straight' as const : 'catenary' as const,
  };
}

/** A capped rope with the same analytic centreline as the endpoint diagnostics.
 * Surface rings follow arc length. No Catmull-Rom refit can move a tied end. */
export function tentCatenaryGeometry(start: TentTiePoint, end: TentTiePoint, radius: number, options: TentCatenaryOptions = {}) {
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('Tent rope radius must be positive and finite');
  const profile = tentCatenary(start, end, options), radial = options.radialSegments ?? 6;
  if (!Number.isInteger(radial) || radial < 3 || radial > 32) throw new RangeError('Tent rope radialSegments must be an integer from 3 to 32');
  if (profile.chordLength === 0) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    empty.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
    empty.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
    empty.setIndex([]); return empty;
  }
  const segments = options.segments ?? 24, tube = new THREE.TubeGeometry(profile.curve, segments, radius, radial, false);
  const position = tube.getAttribute('position'), normal = tube.getAttribute('normal'), uv = tube.getAttribute('uv');
  const p = Array.from(position.array), n = Array.from(normal.array), tex = Array.from(uv.array), index = Array.from(tube.index!.array);
  for (const endIndex of [0, 1]) {
    const center = new THREE.Vector3(...(endIndex ? end : start));
    const outward = profile.curve.getTangent(endIndex).multiplyScalar(endIndex ? 1 : -1);
    const centerId = p.length / 3, ringStart = endIndex * segments * (radial + 1);
    p.push(...center.toArray()); n.push(...outward.toArray()); tex.push(.5, .5);
    for (let j = 0; j < radial; j++) {
      const source = ringStart + j;
      p.push(position.getX(source), position.getY(source), position.getZ(source));
      n.push(...outward.toArray()); tex.push(.5 + .5 * Math.cos(j / radial * Math.PI * 2), .5 + .5 * Math.sin(j / radial * Math.PI * 2));
    }
    const a = new THREE.Vector3().fromBufferAttribute(position, ringStart).sub(center);
    const b = new THREE.Vector3().fromBufferAttribute(position, ringStart + 1).sub(center);
    const forward = a.cross(b).dot(outward) > 0;
    for (let j = 0; j < radial; j++) {
      const first = centerId + 1 + j, second = centerId + 1 + (j + 1) % radial;
      index.push(centerId, forward ? first : second, forward ? second : first);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  geometry.setIndex(index); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  tube.dispose(); return geometry;
}
