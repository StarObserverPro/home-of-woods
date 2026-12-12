// CSS height of a typical cap or bunch. Preserve its position, size and colour
// when dropping the gills and calyx. Hysteresis avoids swapping on each step.
export function forageLevel(pixels:number,last:number,distance=0):0|1|2 {
  if(distance>(last===0?42:48)||pixels<(last===0?5:3.5))return 0;
  return pixels>(last===2?20:26)?2:1;
}
