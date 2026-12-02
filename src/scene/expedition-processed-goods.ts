import * as THREE from 'three';
import {berryWorkItemGrip, createBerryWorkItem} from './expedition-berry-work.ts';
import {sapAnchor, sapMesh, sapPaintedMetal, turnSapProfile} from './expedition-sap-geometry.ts';
import {scrapGeometry, scrapMaterial} from './scrap-geometry.ts';
import type {Resources} from './resources.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';

export type ExpeditionProcessedGood = 'dried-forest-fruit' | 'dried-mushroom' | 'nut-rations' | 'scrap-fuel';

export function createGroundBerryPortion(resources: Resources, item: 'serviceberry' | 'dried-forest-fruit'): ExpeditionWorkProp {
  const root = createBerryWorkItem(resources, item, 'ground');
  const grip = new THREE.Object3D(); grip.name = `${item}-physical-grip`;
  berryWorkItemGrip(root, grip.position, grip.quaternion);
  root.add(grip);
  return {root, grip};
}

function createLeafPortion(resources: Resources, item: 'dried-mushroom' | 'nut-rations') {
  const root = new THREE.Group(); root.name = item;
  const fungus = item === 'dried-mushroom';
  const shell = resources.geometry(`forest-ration-scoop:${item}`, () => turnSapProfile([
    [0, 0, '#6b5f3e'], [.079, 0, '#6b5f3e'], [.114, .012, '#8b7649'], [.145, .040, '#b39354'],
    [.148, .062, '#cfb176'], [.136, .065, '#d3b879'], [.125, .050, '#b39554'], [.081, .027, '#95824b'], [0, .022, '#877645'],
  ], 16, .81));
  const leaf = sapPaintedMetal(resources, .87, 0);
  sapMesh(root, `${item}-doubled-leaf-dish`, shell, leaf);
  const piece = resources.geometry(`forest-ration-food:${item}`, () => turnSapProfile(fungus ? [
    [0, 0, '#695345'], [.026, .001, '#765e48'], [.047, .008, '#9b7650'], [.050, .016, '#866044'],
    [.045, .023, '#b58a60'], [.037, .028, '#bca57b'], [.022, .031, '#d0b98a'], [0, .034, '#c9b481'],
  ] : [
    [0, 0, '#65513c'], [.021, .001, '#805735'], [.032, .009, '#a57748'], [.033, .022, '#c49a62'],
    [.028, .034, '#d5b784'], [.019, .041, '#d2ab75'], [.011, .043, '#dfc590'], [0, .044, '#ddbf8a'],
  ], fungus ? 11 : 8, fungus ? .59 : .89));
  const contents = [
    [-.064, .034, -.028, .89], [.018, .033, -.043, -.71], [.079, .040, -.017, .52],
    [-.046, .034, .027, -.33], [.043, .034, .034, 1.27],
  ] as const;
  for (const [i, [x, y, z, angle]] of contents.entries()) {
    const bit = sapMesh(root, `${item}-piece-${i + 1}`, piece, leaf, [x, y, z]);
    bit.rotation.y = angle;
    bit.rotation.z = (i - 2) * .09;
    bit.scale.setScalar(.88 + (i % 3) * .11);
  }
  const grip = sapAnchor(root, `${item}-front-rim-grip`, [0, .056, .115]);
  return {root, grip};
}

function createKindlingPiece(resources: Resources) {
  const root = new THREE.Group(); root.name = 'scrap-fuel';
  const shape = resources.geometry('forest-kindling-piece', () => {
    const g = scrapGeometry('forest-kindling-piece').rotateZ(-Math.PI / 2).scale(.69, .55, .65);
    g.computeBoundingBox(); g.translate(0, -g.boundingBox!.min.y, 0); return g;
  });
  sapMesh(root, 'split-kindling-grain', shape, scrapMaterial(resources));
  return {root, grip:sapAnchor(root, 'split-kindling-grip', [.07, .059, .006])};
}

/** The bench, the hand, and the ground share one supported model for each cooked or dried portion. */
export function createExpeditionProcessedGood(resources: Resources, item: ExpeditionProcessedGood): ExpeditionWorkProp {
  if (item === 'dried-forest-fruit') return createGroundBerryPortion(resources,item);
  if (item === 'scrap-fuel') return createKindlingPiece(resources);
  return createLeafPortion(resources,item);
}
