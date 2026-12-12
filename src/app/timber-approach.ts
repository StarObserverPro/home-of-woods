/** The local X axis follows the stem. Both usable approaches are normal
 * to it, including rotated windfall pieces freed by the lever. */
export function timberSides(yaw:number,preferred:number){
  const first=Math.cos(preferred-yaw)>=0?yaw:yaw+Math.PI;
  return [first,first+Math.PI];
}
