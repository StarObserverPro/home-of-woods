import * as T from 'three';
import type {Resources} from './resources.ts';
import type {Tree} from '../world/layout.ts';
import type {GameState} from '../domain/state.ts';
import type {ForestViewInput} from './forest-view-plan.ts';
export function createUnderstory(r:Resources,trees:Tree[],selections:Map<string,T.Object3D>):{
 group:T.Group;
 readonly chunkKeys:readonly string[];
 /** Increment activeChunksRevision when mutating the supplied chunk set. Omit it to compare membership each update. */
 /** Optional current/forecast views retain whole plants, planar reflections and solid shadow casters. */
 update(state:GameState,activeChunks?:ReadonlySet<string>,activeChunksRevision?:number,view?:ForestViewInput):void;
 stats():Record<string,unknown>;
};
