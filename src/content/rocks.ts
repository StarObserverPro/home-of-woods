/** Scene units. Traversable decoration remains shallowly embedded in the terrain. */
export const ROCK_SCATTER = {
  seed: 0x5a17c9,
  pathClearance: 2.75,
  insetHeight: .22,
  chipHeight: .10,
  steepSlope: 1.12,
  maximumInstances: 720,
  maximumTriangles: 160000,
  variants: 3,
  campPockets: [[-30, -1.2], [-29.5, 14.7], [-45.5, -4], [-49, 17.8], [-37, 20], [-36, -4.7]] as const,
  // Authored grassy shoulder: one embedded main stone and smaller weathered companions.
  campShoulder: [[-30.2, 13, .60], [-29.5, 10.7, .20], [-31.1, 13.4, .16], [-28.2, 12.5, .30], [-29.8, 13.9, .18]] as const,
  palette: {field: '#9ca79b', talus: '#929b91', river: '#7f9590'},
} as const;

/** Thin material contact, in world units. It follows terrain, not the model's local Y. */
export const ROCK_CONTACT_SURFACE = {
  minimumBand: .035,
  maximumBand: .21,
  radiusToBand: .15,
  colorStrength: .76,
  detailFade: [.035, .12] as const,
} as const;

/** Fixed main-game inspection views; these are not a second renderer or camera rig. */
export const ROCK_VIEWS = {
  rocksCamp: {label: '散石 · 营地路肩', target: [-29.5, 22, 14.7], yaw: -.45, elevation: .38, distance: 13, zoom: 1},
  rocksSlope: {label: '散石 · 坡路', target: [-18.5, 27.9, -35], yaw: .9, elevation: .30, distance: 13, zoom: 1},
  rocksBank: {label: '散石 · 溪岸', target: [1, 2.3, 60], yaw: -1.3, elevation: .26, distance: 15, zoom: 1},
  rocksBankPhone: {label: '散石 · 竖屏溪岸', target: [16.3, 3.75, 50.7], yaw: -1.05, elevation: .28, distance: 11, zoom: 1},
  rocksDetail: {label: '散石 · 近距离轮廓', target: [-44.9, 10.9, 37.8], yaw: .30, elevation: .32, distance: 9, zoom: 1},
  rocksDetailPhone: {label: '散石 · 竖屏近景', target: [-42.78, 11.35, 37.27], yaw: .30, elevation: .32, distance: 7.5, zoom: 1},
  rocksFar: {label: '散石 · 中远景', target: [-29.5, 22, 14.7], yaw: -.45, elevation: .38, distance: 36, zoom: 1},
  rocksTurn: {label: '散石 · 相邻转镜', target: [-44.9, 10.9, 37.8], yaw: .63, elevation: .32, distance: 9, zoom: 1},
} as const;
