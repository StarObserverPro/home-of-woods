import type {ExpeditionId} from './forest-expedition.ts';
import type {Point} from './world.ts';

export type TrailRestId = 'pass' | 'downstream';
export type TrailRest = {
  id: TrailRestId; mapId: ExpeditionId; name: string; stand: Point; seat: Point; yaw: number;
};

// Seat is the sitting anchor. The split log is centred just behind the player.
export const TRAIL_REST_LOG = {halfLength:1.15, halfDepth:.35, behindSeat:.13, height:.60, seatFrontOffset:.06, reach:.03} as const;
export const TRAIL_RESTS = [
  {id:'pass', mapId:'upper', name:'山坡歇脚处', stand:{x:-23.65,z:-63}, seat:{x:-22.5,z:-63}, yaw:-Math.PI/2},
  {id:'downstream', mapId:'lower', name:'溪边歇脚处', stand:{x:-5,z:53.35}, seat:{x:-5,z:54.5}, yaw:Math.PI},
] as const satisfies readonly TrailRest[];

// Bends of the two camp footpaths, excluding START and the standing anchor.
// These are route candidates only. A changed camp may require a new path.
export const TRAIL_BENDS:Record<TrailRestId,readonly Point[]> = {
  pass:[{x:-27,z:-6},{x:-24,z:-6},{x:-22.5,z:-7.5}],
  downstream:[{x:-33,z:10.5},{x:-18,z:27},{x:-18,z:46.5},{x:-13.5,z:48},
    {x:-9,z:49.5},{x:-4.5,z:48},{x:-3,z:49.5}],
};
