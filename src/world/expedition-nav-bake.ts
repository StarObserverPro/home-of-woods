import type {ExpeditionLayout} from './forest-expedition.ts';

// Only static ground predicates and four-way edges are cached. The entrance,
// connected component, resource sites and each actual path remain live.
const header=5,format=0x48574e01;
const mix=(hash:number,v:number)=>Math.imul(hash^v,16777619)>>>0;
function fingerprint(layout:ExpeditionLayout){
  const {definition,grid,trees}=layout;
  let hash=definition.seed;
  for(const c of layout.id)hash=mix(hash,c.charCodeAt(0));
  for(const v of Object.values(definition.stream))hash=mix(hash,Math.round(v*1e6));
  for(const v of grid.positions)hash=mix(hash,Math.round(v*1000));
  for(const t of trees){
    for(const c of t.kind)hash=mix(hash,c.charCodeAt(0));
    for(const v of [t.x,t.z,t.trunkRadius])hash=mix(hash,Math.round(v*1e5));
  }
  return hash;
}
function checksum(bytes:Uint8Array){
  let hash=2166136261;
  for(let i=0;i<bytes.length;i++)hash=mix(hash,bytes[i]);
  return hash;
}
export function packNavigation(layout:ExpeditionLayout,nav:{walkable:Uint8Array;edges:Uint8Array}){
  const {columns,rows}=layout.grid;
  const buffer=new ArrayBuffer(4*header+columns*rows);
  const cells=new Uint8Array(buffer,4*header);
  for(let i=0;i<cells.length;i++)cells[i]=nav.walkable[i]<<4|nav.edges[i];
  new Uint32Array(buffer,0,header).set([format,columns,rows,fingerprint(layout),checksum(cells)]);
  return buffer;
}
export function unpackNavigation(layout:ExpeditionLayout,buffer:ArrayBuffer){
  const {columns,rows}=layout.grid;
  if(buffer.byteLength!==4*header+columns*rows)return;
  const [version,w,h,key,sum]=new Uint32Array(buffer,0,header);
  if(version!==format||w!==columns||h!==rows||key!==fingerprint(layout))return;
  const cells=new Uint8Array(buffer,4*header);
  if(sum!==checksum(cells))return;
  const walkable=new Uint8Array(cells.length),edges=new Uint8Array(cells.length);
  for(let i=0;i<cells.length;i++){
    const v=cells[i],x=i%columns;
    if(v>31||(v!==0&&v<16))return;
    // Check both directions even on the outer boundary. A set bit must
    // always point to a walkable neighbour in the same row or column.
    if((v&1)&&(x===columns-1||!(cells[i+1]&2))||
       (v&2)&&(!x||!(cells[i-1]&1))||
       (v&4)&&!(cells[i+columns]&8)||(v&8)&&!(cells[i-columns]&4))return;
    walkable[i]=v>>4;
    edges[i]=v&15;
  }
  return {walkable,edges};
}
