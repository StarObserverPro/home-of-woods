export const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
export const ramp=(t,a,b)=>smooth((t-a)/(b-a));
export const CUT={height:.88,join:1.65,fallStart:2.15,impact:4.15};
// A brief lean loads the hinge. As the stem leans farther, gravity
// accelerates it. Retain speed all the way to the first ground contact.
export function fallProgress(t){
  const u=clamp((t-CUT.fallStart)/(CUT.impact-CUT.fallStart));
  return u*u*(.86+.14*u);
}
