/** The lower work shelf and the hanging rail can be used independently. */
export const PRESERVES=[
  {id:'salt',label:'盐渍鲜菌',name:'盐渍菌',out:'salted-caps',icon:'盐',form:'salted',work:7,rest:0,
    inputs:[['fungi','鲜菌',2],['food-salt','盐',1]],note:'可配米煮盐菌米粥。'},
  {id:'ferment',label:'装罐发酵',name:'林果酿',out:'berry-culture',icon:'酿',form:'drink',work:8,rest:100,
    inputs:[['fruit','林间鲜果',3]],note:'盖好罐后可离开。果酿用木杯喝，不计正餐。'},
] as const;
export type PreserveId=typeof PRESERVES[number]['id'];
export const preserveRecipe=(id:unknown)=>PRESERVES.find(p=>p.id===id);
export const WORK_SHELF={top:.675,z:1.046,stand:1.804} as const;
