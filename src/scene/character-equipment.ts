import * as THREE from 'three';
import type {Models} from './models.ts';
import type {Resources} from './resources.ts';
import {FIELD_EQUIPMENT_FIT} from '../content/character-equipment.ts';

export type EquipmentModels=Pick<Models,'clone'>;

/** Both inventory variants use the same admitted pack, in a single +Z-forward
 * character frame. Templates and GPU resources remain owned by Models/Resources.
 */
export function createFieldPack(_resources:Resources,models:EquipmentModels,
    options:{variant:'starter'|'travel';localMount:boolean}):THREE.Group{
  const root=new THREE.Group();root.name='fitted-field-pack';
  const asset=models.clone('field-pack');
  const travel=options.variant==='travel';
  const fit=FIELD_EQUIPMENT_FIT[options.localMount?'local':'kaykit'][options.variant];
  asset.scale.setScalar(fit.height);
  asset.position.set(0,fit.y,fit.z);
  const straps=asset.getObjectByName('field-pack-shoulder-straps');
  if(straps)straps.scale.z=fit.strapDepth;
  root.add(asset);
  // This existing J01 mount was authored for an old +Z-facing travel-pack box.
  // Cancel that adapter locally; never reverse the shared asset or the live rig.
  if(travel&&options.localMount)root.rotation.y=Math.PI;
  root.userData={equipment:'backpack',asset:'how-character-field-pack',variant:options.variant};
  return root;
}

export function createFieldScarf(_resources:Resources,models:EquipmentModels,options:{localMount?:boolean}={}):THREE.Group{
  const scarf=models.clone('field-scarf');
  scarf.name='fitted-field-scarf';
  const fit=FIELD_EQUIPMENT_FIT[options.localMount?'local':'kaykit'].scarf;
  scarf.scale.z=fit.depth;scarf.position.y=fit.y;
  scarf.userData={...scarf.userData,equipment:'scarf',asset:'how-character-field-scarf'};
  return scarf;
}
