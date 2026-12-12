import type {CrownSite,StandPlan} from './stand-plan.ts';

/** Bake a scalar estimate of open sky, not sun direction or weather. Use
 * adjacent canopy tops in world coordinates, including across tile edges.
 * Each of eight azimuths contributes its highest occluder only. */
export function bakeStandSky(plan:StandPlan){
  const pitch=22;
  type Top={p:CrownSite;top:number;width:number};
  const cells=new Map<number,Top[]>();
  const key=(x:number,z:number)=>x+z*1024;
  function insert(p:CrownSite,grove:boolean){
    const width=grove?p.groveRadius*.72:p.treeWidth;
    const top=p.y+(grove?Math.min(p.treeHeight*.76,p.groveRadius):p.treeHeight);
    const index=key(Math.floor(p.x/pitch),Math.floor(p.z/pitch));
    const cell=cells.get(index);
    if(cell)cell.push({p,top,width});else cells.set(index,[{p,top,width}]);
  }
  for(const p of plan.groups)insert(p,true);
  for(const p of plan.leaders)insert(p,false);
  for(const p of plan.fringe)insert(p,false);
  const horizon=new Float32Array(8);
  for(const [index,cell] of cells)for(const {p,top,width} of cell){
    horizon.fill(0);
    const y=p.y+(top-p.y)*.65;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const neighbors=cells.get(index+key(i,j));
      if(!neighbors)continue;
      for(const other of neighbors){
        if(other.p===p||other.top<=y)continue;
        const dx=other.p.x-p.x,dz=other.p.z-p.z,d2=dx*dx+dz*dz;
        if(d2>=pitch*pitch)continue;
        const slot=Math.round(Math.atan2(dz,dx)*4/Math.PI)&7;
        const dh=other.top-y;
        const slope=dh/Math.sqrt(dh*dh+Math.max(width*width*.16,d2));
        const arc=Math.min(1,2.7*other.width/Math.sqrt(d2+.1));
        horizon[slot]=Math.max(horizon[slot],slope*arc*(1-d2/(pitch*pitch)));
      }
    }
    let sum=0;
    for(const h of horizon)sum+=h;
    p.sky=Math.fround(1-sum/8);
  }
}
