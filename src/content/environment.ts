/** Authored alpine massifs; decorative and independent of playable land. */
export type MountainDefinition = {
 id:string; center:readonly [number,number]; radius:readonly [number,number];
 baseY:number; height:number; snowLine:number; seed:number;
 // Each crest point holds normalized east, south and height coordinates.
 spine:readonly (readonly [number,number,number])[]; segments:readonly [number,number];
};
export const MOUNTAINS: readonly MountainDefinition[] =[
 {id:'crown',center:[-58,-620],radius:[345,270],baseY:-7,height:301,snowLine:.40,seed:7,
  spine:[
   [-1,.05,.02],[-.76,.04,.21],[-.58,-.04,.38],[-.48,.06,.56],[-.4,.02,.47],
   [-.30,-.09,.72],[-.25,-.10,.73],[-.16,-.14,.96],[-.105,-.17,1],[-.025,-.16,.96],
   [.034,-.17,.965],[.07,-.16,.88],[.19,-.07,.63],[.30,.025,.78],[.36,.02,.70],
   [.50,.09,.36],[.65,.07,.28],[.78,-.03,.13],[1,.03,.02],
  ],segments:[78,48]},
 {id:'west-wall',center:[-515,-555],radius:[275,235],baseY:-10,height:212,snowLine:.58,seed:19,
  spine:[
   [-1,0,.02],[-.74,-.20,.52],[-.57,-.07,.48],[-.36,.06,.91],[-.23,.04,.82],
   [-.06,-.15,.48],[.14,-.09,.71],[.22,-.04,.97],[.30,-.02,1],[.38,.01,.83],
   [.48,.1,.81],[.62,.08,.39],[.81,.05,.19],[1,0,.03],
  ],segments:[48,30]},
 {id:'east-divide',center:[490,-660],radius:[320,252],baseY:-12,height:247,snowLine:.65,seed:31,
  spine:[
   [-1,0,.01],[-.81,.03,.15],[-.64,.01,.47],[-.52,-.05,.49],[-.36,-.07,.34],
   [-.19,.04,.52],[-.03,.07,.84],[.08,.035,.74],[.26,-.15,1],[.33,-.14,.92],
   [.5,-.02,.51],[.74,.07,.54],[1,0,.02],
  ],segments:[52,34]},
 {id:'distant-crown',center:[-34,-970],radius:[610,240],baseY:-8,height:256,snowLine:.55,seed:43,
  spine:[
   [-1,0,.05],[-.76,.13,.55],[-.64,-.06,.45],[-.48,.09,.87],[-.34,.06,.72],
   [-.08,-.02,.54],[.05,.08,.66],[.22,-.1,.42],[.38,.08,.82],[.48,.05,.69],
   [.58,.02,1],[.72,.07,.67],[1,0,.05],
  ],segments:[46,24]},
 // Low rock spurs sit closer to the forest on either side of the snowfields.
 {id:'west-spur',center:[-308,-512],radius:[174,143],baseY:-9,height:174,snowLine:.88,seed:61,
  spine:[
   [-1,0,.04],[-.82,.04,.43],[-.65,-.09,.65],[-.50,.03,.91],[-.33,-.06,.80],
   [-.18,.04,.93],[-.08,.08,.91],[.01,.03,.80],[.09,-.08,.91],[.17,-.03,.87],
   [.28,-.13,.82],[.45,.05,1],[.54,.01,.93],[.71,-.11,.72],[1,.04,.08],
  ],segments:[24,10]},
 {id:'east-spur',center:[262,-540],radius:[220,160],baseY:-9,height:190,snowLine:.90,seed:83,
  spine:[
   [-1,0,.04],[-.76,.06,.59],[-.62,-.12,.77],[-.42,.07,.60],[-.26,-.09,.91],
   [-.16,.02,.94],[.04,-.08,.78],[.16,.10,1],[.28,.08,.83],[.4,-.09,.88],
   [.59,.02,.61],[.77,.08,.71],[1,0,.04],
  ],segments:[24,10]},
];
export const ENVIRONMENT_STYLE = {
  reference: "https://sky-porch.starobserverpro.chatgpt.site",
  turbidity: 2.2,
  rayleigh: 2.4,
  mieCoefficient: .0042,
  mieDirectionalG: .82,
  cloudCoverage: .28,
  cloudDensity: .43,
  cloudScale: .00072,
  cloudSpeed: .0000011,
  // Sky's physical horizon is very bright; calibrate its radiance before PMREM and tone mapping.
  skyRadianceScale: .11,
  skyTint: [.68, .84, 1] as const,
  sunDirection: [-.52, .81, -.28] as const,
  ambientIntensity: 1.05,
  airColor: [.23, .34, .48] as const,
  airDensity: .00034,
  airHeight: 230,
  recommendedExposure: .85,
  environmentIntensity: .30,
};
// A priori geometry envelope. Browser draw cost remains view-dependent and is sampled by the app.
export const ENVIRONMENT_LIMITS = { triangles: 18000, meshes: 7, materialVariants: 2 };
