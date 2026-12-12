import {CAMP_PROPS} from '../content/scene-props.ts';
import {MEAL_CURTAIN_RULES} from '../content/meal-vessels.ts';
import type {InventoryState} from './inventory.ts';

/** Both the conducting spoon and the curtain call borrow the nearest actual prep kit. */
export function nearestPrepTable(inventory:InventoryState):string|null {
  let id:string|null=null, distanceSquared=MEAL_CURTAIN_RULES.presenceRadius**2;
  for(const item of inventory.instances??[]){
    const p=item.location;
    if(item.definitionId!=='furniture.prep-side-table'||p.kind!=='world')continue;
    const d=(p.x-CAMP_PROPS.fire.x)**2+(p.z-CAMP_PROPS.fire.z)**2;
    if(d<distanceSquared||d===distanceSquared&&(id===null||item.instanceId.localeCompare(id)<0)){
      id=item.instanceId;distanceSquared=d;
    }
  }
  return id;
}
