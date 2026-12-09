/** Authored character/prop specifications. Scene consumes these without owning gameplay. */
export const CHARACTER = {
  worldScale: 1.5,
  embeddedScale: .78,
  maxWoodBite: .0375,
  horizontalWindup: .20,
  verticalWindup: .36,
  strokeEnd: .67,
  strikePhase: .58,
  releasePhase: .69,
} as const;
export const CAMP_VISITOR = { id: 'camp-visitor', x: -40, z: -1, radius: .56, waveRange: 12, waveInterval: 9 } as const;

/** The admitted online player; the model key stays stable for existing motion/equipment owners. */
export const LOCAL_PLAYER = {
  model:'j01',
  url:'/assets/characters/j01.glb',
  locomotionUrl:'/assets/characters/j01-locomotion.glb',
} as const;
export const VILLAGER_MODELS = ['villager-j01','villager-j01-02','villager-j02','villager-j02-02'] as const;
export type VillagerModel = typeof VILLAGER_MODELS[number];
export const LOCAL_CHARACTER_MODELS = [LOCAL_PLAYER.model,...VILLAGER_MODELS] as const;
export const LOCAL_CHARACTER_PREFIX = '/__local-character/';
