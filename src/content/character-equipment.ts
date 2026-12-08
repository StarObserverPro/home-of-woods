/** Fits are in the existing chest attachment frames, before each rig's scale.
 * The slimmer J01 mount needs a shallower harness than the broad KayKit torso.
 */
export const FIELD_EQUIPMENT_FIT={
  kaykit:{
    starter:{height:.47,y:-.07,z:-.42,strapDepth:1},
    travel:{height:.55,y:-.10,z:-.44,strapDepth:.87},
    scarf:{depth:1,y:0},
  },
  local:{
    starter:{height:.47,y:-.07,z:-.27,strapDepth:.55},
    travel:{height:.55,y:-.10,z:-.32,strapDepth:.55},
    scarf:{depth:.56,y:-.028},
  },
} as const;
