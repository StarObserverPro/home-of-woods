/** Walked dirt and intermittent washouts, expressed in the game's world units. */
export const ROAD_RELIEF={
  influenceStart:3.0,influenceEnd:4.1,
  centerWidth:1.15,centerDepth:.19,
  shoulderOffset:2.12,shoulderWidth:.78,shoulderHeight:.20,
  grooveOffset:1.7,grooveWidth:.78,grooveDepth:.28,
  hollowSpacing:10.5,hollowLength:[2.6,3.8],hollowWidth:[1.15,1.65],hollowDepth:[.32,.72],
  gradeFade:[.30,.76],
  // Budgets describe the full route. Draw counts are selected per reach.
  stoneBands:[
    {quota:86,min:.16,max:.27},
    {quota:240,min:.092,max:.16},
    {quota:610,min:.054,max:.092},
    {quota:1160,min:.025,max:.054},
  ],
  stoneReach:19, treadCap:.064, shoulderCap:.081,
  stoneTypes:[
    {name:'shale',depth:.60,thickness:.33,colors:['#687779','#818b8a','#79837b','#5c6a70']},
    {name:'andesite',depth:.86,thickness:.60,colors:['#67706b','#848777','#6c7772','#888981']},
    {name:'river',depth:.79,thickness:.65,colors:['#9c9785','#9fa69b','#7c8e84','#afb1a3']},
    {name:'quartz',depth:.57,thickness:.54,colors:['#ddd0ae','#c2b8a6','#d6c8b3','#c7ba97']},
    {name:'ironstone',depth:.75,thickness:.53,colors:['#a77c5a','#af9072','#937a6d','#be9770']},
  ],
} as const;
