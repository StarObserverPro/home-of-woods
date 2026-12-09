import { MOVEMENT, TENT } from './world.ts';
import { TENT_FURNISHINGS, TENT_SCALE, TENT_SHAPE } from './tent.ts';

/** A local room in the same game-unit scale and +Z doorway frame as the exterior. */
export const TENT_ROOM = {
  id: 'tent:interior', parentId: 'tent',
  width: TENT_SHAPE.halfWidth * 2 * TENT_SCALE,
  depth: TENT_SHAPE.halfDepth * 2 * TENT_SCALE,
  height: TENT_SHAPE.ridgeY * TENT_SCALE,
  floorY: TENT_SHAPE.floorY * TENT_SCALE,
  actorRadius: MOVEMENT.radius,
  // Check the admitted J01's actual posed skin against the curved inner canvas,
  // including its headwear and the full authored wind excursion. The walking
  // band remains a navigation bound, not a cached height from the former player.
  walkHalfX: 1.45,
  // Reserve space for the turned body and canvas thickness. Verify the complete
  // J01 silhouette; feet still use the smaller radius around low belongings.
  wallClearance: .8,
} as const;

export const TENT_ENTRY = { x: 0, z: 2.85 };
export const TENT_USE_REACH = .4;
export const TENT_PORTAL = {
  threshold: { x: TENT.x, z: TENT.z + TENT_SHAPE.doorZ * TENT_SCALE },
  // The door and workbench leave a clear strip too narrow for the 1.5-unit grid.
  // Enter it from the right shoulder instead of snapping the landing into either object.
  landing: { x: TENT.x, z: TENT.z + 5.15 },
  approach: { x: TENT.x + 5, z: TENT.z + 5.15 },
  outward: { x: 0, z: 1 }, outwardFacing: 0, approachReach: .65,
} as const;

/** Furnishing footprints share their source dimensions with both renderings. */
export const TENT_ROOM_BLOCKERS = [
  { id: 'tent:sleeping-bag', x: TENT_FURNISHINGS.sleepingBag.x * TENT_SCALE,
    z: TENT_FURNISHINGS.sleepingBag.z * TENT_SCALE,
    halfX: TENT_FURNISHINGS.sleepingBag.width * TENT_SCALE / 2,
    halfZ: TENT_FURNISHINGS.sleepingBag.length * TENT_SCALE / 2 },
  ...(['drum', 'bowl'] as const).map(id => ({ id: `tent:${id}`,
    x: TENT_FURNISHINGS[id].x * TENT_SCALE, z: TENT_FURNISHINGS[id].z * TENT_SCALE,
    halfX: TENT_FURNISHINGS[id].radius * TENT_SCALE,
    halfZ: TENT_FURNISHINGS[id].radius * TENT_SCALE })),
] as const;
