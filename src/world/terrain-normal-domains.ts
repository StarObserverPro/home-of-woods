/**
 * Smooth connected triangle fans, except at genuine sharp geometric edges in
 * an explicitly authored macro rock body. No land-cover or triangle-centroid
 * classification creates a normal seam. Positions and contact topology stay
 * unchanged; the returned corner domains only control attribute duplication.
 */
export function terrainNormalDomains(
  positions:readonly number[],triangles:readonly number[],
  creaseAllowed:(x:number,z:number)=>boolean,creaseAngle:number,
){
  const parent=Array.from({length:triangles.length},(_,i)=>i);
  const root=(i:number):number=>{let r=i;while(parent[r]!==r)r=parent[r];while(parent[i]!==i){const next=parent[i];parent[i]=r;i=next;}return r;};
  const join=(a:number,b:number)=>{a=root(a);b=root(b);if(a!==b)parent[b]=a;};
  type Face={normal:readonly [number,number,number]};
  type Edge={face:number;first:number;second:number};
  const faces:Face[]=[],edges=new Map<string,Edge[]>();
  for(let corner=0;corner<triangles.length;corner+=3){
    const [a,b,c]=triangles.slice(corner,corner+3),ax=positions[a*3],ay=positions[a*3+1],az=positions[a*3+2];
    const ux=positions[b*3]-ax,uy=positions[b*3+1]-ay,uz=positions[b*3+2]-az;
    const vx=positions[c*3]-ax,vy=positions[c*3+1]-ay,vz=positions[c*3+2]-az;
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,length=Math.hypot(nx,ny,nz)||1;
    faces.push({normal:[nx/length,ny/length,nz/length]});
    for(let i=0;i<3;i++){
      const first=corner+i,second=corner+(i+1)%3,vi=triangles[first],vj=triangles[second],key=vi<vj?`${vi}:${vj}`:`${vj}:${vi}`;
      const edge=edges.get(key)??[];edge.push({face:corner/3,first,second});edges.set(key,edge);
    }
  }
  const cosine=Math.cos(creaseAngle);let creaseEdges=0;
  for(const shared of edges.values()){
    if(shared.length!==2)continue;
    const [a,b]=shared,na=faces[a.face].normal,nb=faces[b.face].normal;
    const vi=triangles[a.first],vj=triangles[a.second];
    const x=(positions[vi*3]+positions[vj*3])/2,z=(positions[vi*3+2]+positions[vj*3+2])/2;
    const sharp=na[0]*nb[0]+na[1]*nb[1]+na[2]*nb[2]<cosine&&creaseAllowed(x,z);
    if(sharp){creaseEdges++;continue;}
    join(a.first,triangles[b.first]===vi?b.first:b.second);
    join(a.second,triangles[b.first]===vj?b.first:b.second);
  }
  return {domains:parent.map((_,i)=>root(i)),creaseEdges};
}
