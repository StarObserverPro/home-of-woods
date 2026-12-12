/** A single world-clock score for the worker, tools, tree, camera and UI.
 * Seconds are game time. Repeated beats count complete axe or push/pull cycles. */
export const FELLING_STEPS = [
  ['survey', 3.4, 1, '抬头看树'],
  ['approach', 1.9, 1, '绕到树前'],
  ['notch', 4.4, 4, '开倒口'],
  ['circle', 2, 1, '绕到树后'],
  ['saw', 5.6, 8, '锯树干'],
  ['retreat', 1.55, 1, '收锯退开'],
  ['fall', 2.55, 1, '树干倒下'],
  ['settle', .65, 1, '等树干落稳'],
  ['limbWalk', 2.45, 1, '走到树干旁'],
  ['limb', 3, 3, '去枝'],
  ['buckWalk', 1.1, 1, '换位量长'],
  ['buck', 2.8, 4, '截段'],
  ['gather', 1.7, 1, '归堆'],
  ['return', 2.15, 1, '回到树桩旁'],
] as const;
export type ForestryStage = typeof FELLING_STEPS[number][0];
type Window = {start:number;seconds:number;end:number;count:number;label:string};
function schedule(){
  let now=0;
  const windows={} as Record<ForestryStage,Window>;
  for(const [stage,seconds,count,label] of FELLING_STEPS){
    const end=Math.round(1000*(now+seconds))/1000;
    windows[stage]={start:now,seconds,end,count,label};
    now=end;
  }
  return windows;
}
export const FORESTRY_TIMING=schedule();
export const forestryDuration=FORESTRY_TIMING.return.end;
export function forestryBeat(elapsed:number){
  const at=Math.min(forestryDuration,Math.max(0,elapsed));
  const [stage]=FELLING_STEPS.find(([key])=>at<FORESTRY_TIMING[key].end-1e-8)??FELLING_STEPS[FELLING_STEPS.length-1];
  const {start,seconds,count,label}=FORESTRY_TIMING[stage];
  const progress=Math.min(1,Math.max(0,(at-start)/seconds));
  const stroke=Math.min(count-1,Math.floor(progress*count+1e-8));
  return {stage,progress,cycle:Math.max(0,progress*count-stroke),stroke,count,label};
}
export type ForestryBeat=ReturnType<typeof forestryBeat>;
const chopSeconds=FORESTRY_TIMING.fall.start;
const impactSeconds=FORESTRY_TIMING.fall.seconds;
const sortSeconds=forestryDuration-FORESTRY_TIMING.settle.start;

export const FORESTRY = {
  harvestItemId: 'wood',
  harvestQualityId: 'ordinary',
  basePoints: 24,
  interactRange: 3.6,
  reachBeyondTrunk: 1.15,
  preferredStandOffset: 1.1,
  chopSeconds,
  hits: FORESTRY_TIMING.notch.count,
  impactSeconds,
  sortSeconds,
  fallSeconds: impactSeconds + sortSeconds,
  regrowDelay: 150,
  saplingSeconds: 300,
  dressedDiameterMm: 280,
  limb: {lengthMm:1200, thicknessMm:60, straightness:'straight'},
  pileOffsets: {logs:2.2, branches:4.75, scraps:6.6},
  crown: {
    small: {branches:1, scraps:2},
    spreading: {branches:2, scraps:2},
    large: {branches:2, scraps:3},
  },
} as const;
