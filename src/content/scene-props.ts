import {CABIN,TENT} from './world.ts';
import {ALTAR_SITE,ALTAR_YAW,type AltarDisplay,type OfferingMode} from './altar.ts';
import {runtimeModelEnabled} from './assets.ts';
import {ROCK_VIEWS} from './rocks.ts';
export const CAMP_PROPS = {
  // Keep a clear open strip between the hearth, canvas and both wood stores.
  fire: {id:'camp-fire',x:-35,z:14,radius:1.6},
  logs: {id:'camp-log-store',x:-25,z:-3,radius:2.1},
  dryer: {id:'camp-drying-rack',x:-40,z:18,radius:1.3},
  altar: ALTAR_SITE,
} as const;
export const DINING_SEAT = {x:CAMP_PROPS.fire.x+2.6,z:CAMP_PROPS.fire.z+2.1,height:.64,facing:2.85} as const;
export const ALTAR_STATES = ['dormant','ready','answering','resting'] as const;
export type AltarState = typeof ALTAR_STATES[number];
export type SceneAppearance = AltarDisplay & {hour:number;fire:boolean;altar:AltarState;offering:OfferingMode;reflections:boolean};
/** Visual candidate only; the M2 calendar and resource renewal use their own explicit rules. */
export const VISUAL_DAY_SECONDS=1200;
const PLAYER_VIEWS={
  woodcraft:{label:'营地木料堆',target:[-29,22,7],yaw:-.65,elevation:.6,distance:14,zoom:1},
  meal:{label:'篝火边读故事',target:[DINING_SEAT.x,22.5,DINING_SEAT.z],yaw:-.55,elevation:.30,distance:11,zoom:1},
} as const;
const REVIEW_VIEWS = () => ({
  ...ROCK_VIEWS,
  horizon:{label:'营地望远山',target:[-8, 90, -130],yaw:-0.071027,elevation:-0.066924,distance:254.208576,zoom:1},
  upstream:{label:'溪谷上游',target:[120, 18, -40],yaw:-0.726642,elevation:0.330653,distance:190.968584,zoom:1},
  downstream:{label:'溪谷下游',target:[-90, 6, 140],yaw:2.018316,elevation:0.371386,distance:148.798521,zoom:1},
  ridge:{label:'越岭山路',target:[-54, 53, -143],yaw:-0.229642,elevation:0.478329,distance:89.073004,zoom:1},
  bank:{label:'溪谷岩壁',target:[55, 18, 22],yaw:-0.383284,elevation:0.317929,distance:70.377553,zoom:1},
  wildlife:{label:'林间动物',target:[-36.5,22.2,1],yaw:-.3,elevation:.50,distance:25,zoom:1},
  stagVista:{label:'远坡雄鹿 · 检视',target:[70,39.8,-40],yaw:-.75,elevation:.28,distance:32,zoom:1},
  goatVista:{label:'崖上山羊 · 检视',target:[55,16.8,36],yaw:-.72,elevation:.28,distance:26,zoom:1},
  squirrel:{label:'松鼠近景',target:[-43,22.05,-4],yaw:-.55,elevation:.35,distance:6,zoom:1},
  fox:{label:'小狐狸 · 眼神检视',target:[-31,22.15,1.2],yaw:.18,elevation:.18,distance:3.6,zoom:1},

  homeLighting:{label:'木屋墙根 · 光照检视',target:[CABIN.x,23.5,CABIN.z+2],yaw:-.65,elevation:.38,distance:22,zoom:1},
  cabinNear:{label:'木屋原木 · 门前近景',target:[CABIN.x-.6,25.2,CABIN.z+2.6],yaw:-.35,elevation:.20,distance:21,zoom:1},
  cabinSteps:{label:'木屋踏步 · 构造近景',target:[CABIN.x-.96,22.15,CABIN.z+6.8],yaw:-.72,elevation:.30,distance:6.6,zoom:1},
  cabinFoundation:{label:'木屋石基 · 转角近景',target:[CABIN.x-6.25,22.15,CABIN.z+4.65],yaw:-.80,elevation:.21,distance:6.8,zoom:1},
  cabinJoinery:{label:'木屋原木 · 木节与端头',target:[CABIN.x-5.6,24.7,CABIN.z+4.65],yaw:-.58,elevation:.12,distance:7.4,zoom:1},
  cabinRoof:{label:'木屋檐口 · 斜光检视',target:[CABIN.x-2.7,28.4,CABIN.z+2.1],yaw:-.48,elevation:.20,distance:13,zoom:1},
  cabinFar:{label:'木屋原木 · 中远景',target:[CABIN.x,24.8,CABIN.z+1.0],yaw:-.45,elevation:.27,distance:37,zoom:1},
  tentLighting:{label:'帐篷内外 · 光照检视',target:[TENT.x,23,TENT.z],yaw:-.3,elevation:.25,distance:13,zoom:1},
  tentNear:{label:'帐门与毡布 · 近景',target:[TENT.x,24,TENT.z+1.3],yaw:-.08,elevation:.16,distance:14,zoom:1},
  tentSide:{label:'帐布弧度 · 侧面',target:[TENT.x,23.4,TENT.z],yaw:-1.0,elevation:.28,distance:17,zoom:1},
  tentFar:{label:'帐篷纹带 · 中远景',target:[TENT.x,23,TENT.z],yaw:-.45,elevation:.3,distance:32,zoom:1},
  tentJoinery:{label:'帐篷绳扣与木桩 · 近景',target:[TENT.x-4.8,22.8,TENT.z+3.7],yaw:-1.10,elevation:.25,distance:6,zoom:1},
  tentRear:{label:'帐篷后脊与落地 · 检视',target:[TENT.x,23.3,TENT.z-2.5],yaw:-2.65,elevation:.18,distance:15,zoom:1},
  branches:{label:'树杈与树皮',target:[-20,21.2,27],yaw:2.9,elevation:.16,distance:10,zoom:1},
  understory:{label:'树形与林下',target:[-67,28,10],yaw:-.65,elevation:.36,distance:17,zoom:1},
  regenerationEdge:{label:'下坡林窗 · 更新小树',target:[-22,20.7,29],yaw:-2.32,elevation:.12,distance:13.2,zoom:.84},
  regenerationTerrace:{label:'溪谷台地 · 针阔交接',target:[-5,18,33.1],yaw:-2.16,elevation:.09,distance:9.7,zoom:.80},
  overview:{label:'山谷全景',target:[-5,24,15],yaw:-.13,elevation:.28,distance:120,zoom:.76},
  creek:{label:'溪流反光',target:[12,3,48],yaw:2.3,elevation:.36,distance:48,zoom:1},
  creekNear:{label:'河石与细波 · 近景',target:[4.6,1.45,54],yaw:-.94,elevation:.52,distance:5,zoom:1},
  creekBank:{label:'人物与急流 · 河岸',target:[5,2,51.5],yaw:-1.05,elevation:.28,distance:14,zoom:1},
  camp:{label:'营地篝火',target:[-35,22,3],yaw:-.75,elevation:.38,distance:38,zoom:1},
  fire:{label:'火焰近景',target:[CAMP_PROPS.fire.x,22.6,CAMP_PROPS.fire.z],yaw:-.75,elevation:.30,distance:11,zoom:1},
  altar:{label:'林间祭坛',target:[-10,9.5,45],yaw:ALTAR_YAW+.58,elevation:.53,distance:18,zoom:1},
  ritual:{label:'祭品与神谕',target:[-10,13,45],yaw:ALTAR_YAW+.36,elevation:.24,distance:10,zoom:1.05},
  cliffs:{label:'折面山崖',target:[32,18,18],yaw:.42,elevation:.50,distance:86,zoom:.9},
  rim:{label:'崖顶接缝',target:[82,35.4,0],yaw:-.85,elevation:.30,distance:42,zoom:1.05},
  edge:{label:'地形封边',target:[105,8,90],yaw:1.1,elevation:.22,distance:130,zoom:.7},
} as const);
export const VIEWS = {...PLAYER_VIEWS,...(import.meta.env?.PROD ? {} : REVIEW_VIEWS())} as typeof PLAYER_VIEWS & ReturnType<typeof REVIEW_VIEWS>;
export type SceneViewPreset=keyof typeof VIEWS;
export const INSPECTABLE_VIEWS=import.meta.env?.PROD?[]:Object.entries(VIEWS).filter(([id])=>id!=='goatVista'||runtimeModelEnabled('mountain-goat'));
export const WATER_BUDGET={desktopSize:512,mobileSize:256,interval:3,mobileInterval:4,splashCount:54,rapidRocks:9};

