/** Fits are in the existing chest attachment frames, before each rig's scale.
 * The measured J01 torso needs narrower, lower shoulder loops. Its runtime
 * section fit settles these loops onto the admitted shirt's bind-pose surface.
 */
export const FIELD_EQUIPMENT_FIT={
  kaykit:{
    starter:{height:.47,y:-.07,z:-.42,strapDepth:1},
    travel:{height:.55,y:-.10,z:-.44,strapDepth:.87},
    scarf:{depth:1,y:0},
  },
  local:{
    starter:{height:.47,y:-.10,z:-.27,strapDepth:.64,strapWidth:.58,strapHeight:.85},
    travel:{height:.55,y:-.17,z:-.32,strapDepth:.62,strapWidth:.65,strapHeight:.80},
    scarf:{depth:0.6,y:0.035,width:0.58,tail:0.006,knotLift:.007},
  },
} as const;
