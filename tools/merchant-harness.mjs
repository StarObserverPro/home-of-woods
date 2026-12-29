// Fit the tack once at export. A strap follows a row of cross-sections
// of the real hide. Each sample inherits the skin weights at its hit point.
import * as T from 'three';
import assert from 'node:assert/strict';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {MERCHANT_TEAM} from '../src/content/characters.ts';

const vec=(...p)=>new T.Vector3(...p);
const leather='#633824',edge='#a65c31',felt='#336967',gold='#e5ab52';
const tau=2*Math.PI;
export function fitHarness(body){
  const hide=mergeGeometries(body.slice(0,2));
  const {position,skinIndex,skinWeight}=hide.attributes;
  const form=new T.Mesh(hide,new T.MeshBasicMaterial({side:T.DoubleSide}));
  const ray=new T.Raycaster(),pieces=[];
  function surface(origin,normal){
    ray.set(origin,normal);
    const hit=ray.intersectObject(form,false)[0];
    assert.ok(hit&&hit.distance<1,'Missing hide at '+origin.toArray()+' along '+normal.toArray());
    const {point,face:{a,b,c}}=hit;
    const bary=T.Triangle.getBarycoord(point,...[a,b,c].map(i=>vec().fromBufferAttribute(position,i)),vec());
    const blend=new Map();
    [a,b,c].forEach((i,k)=>{
      for(let j=0;j<4;j++){
        const joint=skinIndex.getComponent(i,j);
        blend.set(joint,(blend.get(joint)??0)+skinWeight.getComponent(i,j)*bary.getComponent(k));
      }
    });
    const weights=[...blend].sort((a,b)=>b[1]-a[1]).slice(0,4);
    while(weights.length<4)weights.push([0,0]);
    return {point,normal,joints:weights.map(w=>w[0]),weights:weights.map(w=>w[1])};
  }
  // Rounded strap section, with an inside face and closed ends. Rows follow
  // the strap length. The section winds from left to right across the top.
  function strap(sample,count,width,thickness,color,base=0,loop=false){
    const points=[],joints=[],weights=[],indices=[];
    const profile=[[-.5,.2],[-.4,1],[.4,1],[.5,.2],[.45,-.48],[-.45,-.48]];
    const n=profile.length,rows=loop?count:count+1;
    for(let i=0;i<rows;i++){
      for(const [across,height] of profile){
        const s=sample(i/count,across*width);
        points.push(...s.point.addScaledVector(s.normal,base+height*thickness).toArray());
        joints.push(...s.joints);weights.push(...s.weights);
      }
    }
    const at=i=>vec().fromArray(points,i*3);
    const outward=sample(0,0).normal;
    const flip=at(2).sub(at(1)).cross(at(1+n).sub(at(1))).dot(outward)<0;
    function face(a,b,c){indices.push(a,flip?c:b,flip?b:c);}
    for(let i=0;i<count;i++)for(let j=0;j<n;j++){
      const a=i*n,b=((i+1)%rows)*n,k=(j+1)%n;
      face(a+j,a+k,b+k);face(a+j,b+k,b+j);
    }
    if(!loop)for(let j=1;j<n-1;j++){
      const end=count*n;
      face(0,j+1,j);face(end,end+j,end+j+1);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setIndex(indices);g.computeVertexNormals();
    finish(g,joints,weights,color);
  }
  function finish(g,joints,weights,color){
    g.deleteAttribute('uv');
    assert.equal(joints.length,g.attributes.position.count*4);
    const tint=new T.Color(color),colors=[];
    for(let i=0;i<g.attributes.position.count;i++)colors.push(...tint.toArray());
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
    g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
    pieces.push(g);
  }
  function fitting(s,radius,offset){
    const g=new T.SphereGeometry(radius,8,5).scale(1,1,.46);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(vec(0,0,1),s.normal));
    g.translate(...s.point.clone().addScaledVector(s.normal,offset).toArray());
    const joints=[],weights=[];
    for(let i=0;i<g.attributes.position.count;i++){joints.push(...s.joints);weights.push(...s.weights);}
    finish(g,joints,weights,gold);
  }
  const barrel=(angle,z)=>surface(vec(0,2.2,z),vec(Math.sin(angle),Math.cos(angle),0));
  const {girthZ,ringX,ringHeight}=MERCHANT_TEAM;
  const pad=(t,w)=>barrel((t-.5)*3.55,girthZ+w);
  strap(pad,18,.65,.05,edge);
  strap(pad,18,.55,.042,felt,.035);
  strap((t,w)=>barrel(t*tau,girthZ+w),32,.166,.045,leather,.008,true);
  strap((t,w)=>barrel((t-.5)*3.6,girthZ+w),18,.14,.045,leather,.077);
  // Breast collar cups the front of the shoulders and runs back to the girth.
  const chest=(t,w)=>surface(vec(0,2.035+w,1.015),vec(Math.sin((t-.5)*Math.PI),0,Math.cos((t-.5)*Math.PI)));
  strap(chest,18,.234,.048,leather);
  strap(chest,18,.14,.039,edge,.036);
  fitting(chest(.5,0),.087,.085);
  // Noseband is perpendicular to the sloping bridge of the nose.
  const nose=(t,w)=>surface(vec(0,2.795-.56*w,2.685+.8285*w),
    vec(Math.sin(t*tau),.8285*Math.cos(t*tau),.56*Math.cos(t*tau)).normalize());
  strap(nose,24,.082,.025,leather,0,true);
  const sockets=[];
  for(const side of [-1,1]){
    const sideAt=(y,z)=>surface(vec(0,y,z),vec(side,0,0));
    const trace=(t,w)=>sideAt(ringHeight+w,girthZ+t*.86);
    strap(trace,9,.125,.054,leather,.015);
    const socket=trace(0,0);
    // The shafts pass through these loops along Z. Keep two opposite rim
    // vertices per loop as animated attachment points for the wagon.
    const ring=new T.TorusGeometry(.121,.03,6,12).translate(side*ringX,ringHeight,girthZ);
    const joints=[],weights=[];
    for(let i=0;i<ring.attributes.position.count;i++){
      joints.push(...socket.joints);weights.push(...socket.weights);
    }
    finish(ring,joints,weights,gold);
    sockets.push([3,9].map(i=>vec().fromBufferAttribute(ring.attributes.position,i)));
    fitting(sideAt(2.212,girthZ),.051,.13);
    fitting(trace(.85,0),.052,.069);
    const cheek=(t,w)=>sideAt(3.03-.235*t+w,2.232+.453*t);
    strap(cheek,7,.065,.026,edge);
    strap((t,w)=>sideAt(3.03+.292*t,2.232-.17*t+w),6,.074,.025,leather);
    fitting(cheek(0,0),.056,.037);
    fitting(cheek(.99,0),.037,.027);
  }
  return {geometry:mergeGeometries(pieces),sockets};
}
