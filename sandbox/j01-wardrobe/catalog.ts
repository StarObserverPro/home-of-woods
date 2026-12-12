import { slotIds, type Slot, type Style, type Dye } from '../../src/content/garments.ts';
export * from '../../src/content/garments.ts';

export interface Choice {
  style: Style | 'none';
  dye: Dye;
  upgraded: boolean;
  attached: boolean;
}
export type Outfit = Record<Slot, Choice>;

export function chooseOutfit(style: Style): Outfit {
  return Object.fromEntries(slotIds.map(slot => [slot, {
    style, dye: 'original', upgraded: false, attached: false,
  } satisfies Choice])) as Outfit;
}

export const cameras = { front: '正面', quarter: '斜侧', side: '侧面', back: '背面' } as const;
export const poses = { stand: '站立', walk: '步行', run: '跑步', reach: '抬臂', squat: '屈膝' } as const;
export type CameraAngle = keyof typeof cameras;
export type Pose = keyof typeof poses;
