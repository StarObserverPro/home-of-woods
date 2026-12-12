import * as THREE from 'three';

// Linear pigments for both the authored camp trees and the baked valley stands.
const needles = [new THREE.Color('#3f7362'), new THREE.Color('#829548')];
const leaves = [new THREE.Color('#58925c'), new THREE.Color('#a8af57')];

export function crownPigment(base: THREE.Color, warm: number, conifer: boolean, target = new THREE.Color()) {
  const [coolTip, warmTip] = conifer ? needles : leaves;
  const weight = conifer ? .45 : .38;
  const coolWeight = (1 - warm) * weight, warmWeight = warm * weight;
  return target.setRGB(
    base.r * (1 - weight) + coolTip.r * coolWeight + warmTip.r * warmWeight,
    base.g * (1 - weight) + coolTip.g * coolWeight + warmTip.g * warmWeight,
    base.b * (1 - weight) + coolTip.b * coolWeight + warmTip.b * warmWeight,
  );
}

/** Shade one bough/leaf cluster in its own frame. The low belly is cool
 * while exposed shoulders pick up a warmer hue even under overcast light. */
export function shadeCrown(color: THREE.Color, height: number) {
  const t = THREE.MathUtils.smoothstep(height, .04, .97);
  color.r *= .64 + .71 * t;
  color.g *= .73 + .55 * t;
  color.b *= .86 + .16 * t;
  return color;
}
