import type {ExpeditionId} from '../src/content/forest-expedition.ts';
import {createExpeditionLayout} from '../src/world/forest-expedition.ts';
import {finishTerrain,terrainSteps} from '../src/scene/expedition-terrain.ts';
import {expeditionApronSteps} from '../src/scene/expedition-apron.ts';
import {bakeExpeditionLight} from '../src/scene/expedition-horizon-forest.ts';

// Build only. Use the actual outer terrain triangles, not an independent
// approximation of the height where each tree meets a slope.
export function bakeTrailLight(id:ExpeditionId){
  const layout=createExpeditionLayout(id),ground=finishTerrain(terrainSteps(layout));
  try{
    const apron=finishTerrain(expeditionApronSteps(layout,ground));
    try{return bakeExpeditionLight(layout,apron);}
    finally{apron.geometry.dispose();}
  }finally{ground.dispose();}
}
