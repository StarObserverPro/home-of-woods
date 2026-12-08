/** Scene units. A stepped-over inset is deliberately lower than the player's ankle. */
export const ROCK_SCATTER = {
  seed: 0x5a17c9,
  pathClearance: 2.75,
  insetHeight: .22,
  chipHeight: .10,
  steepSlope: 1.12,
  maximumInstances: 720,
  maximumTriangles: 160000,
  variants: 3,
  campPockets: [[-30, 5], [-29.5, 14.7], [-45.5, -4], [-47, 16.5]] as const,
  palette: {field: '#9ca79b', talus: '#929b91', river: '#7f9590'},
} as const;

/** Fixed main-game inspection views; these are not a second renderer or camera rig. */
export const ROCK_VIEWS = {
  rocksCamp: {label: '散石 · 营地路肩', target: [-30, 22, 5], yaw: -.45, elevation: .38, distance: 13, zoom: 1},
  rocksSlope: {label: '散石 · 坡路', target: [-18.5, 27.9, -35], yaw: .9, elevation: .30, distance: 13, zoom: 1},
  rocksBank: {label: '散石 · 溪岸', target: [1, 2.3, 60], yaw: -1.3, elevation: .26, distance: 15, zoom: 1},
  rocksDetail: {label: '散石 · 近距离轮廓', target: [-30, 21.7, 5], yaw: -.45, elevation: .25, distance: 5, zoom: 1},
  rocksFar: {label: '散石 · 中远景', target: [-30, 22, 5], yaw: -.45, elevation: .38, distance: 36, zoom: 1},
  rocksTurn: {label: '散石 · 相邻转镜', target: [-30, 21.7, 5], yaw: -.12, elevation: .25, distance: 5, zoom: 1},
} as const;
