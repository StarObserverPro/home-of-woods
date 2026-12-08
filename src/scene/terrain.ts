import {paintSceneryTrails} from './trail-material.js';
import {buildClosedTerrain} from '../world/closed-terrain.ts';
import * as THREE from "three";
import { PALETTE, WORLD } from "../content/world.ts";
import {
  heightAt,
  pathDistance,
  riverX,
  vertexHeight,
} from "../world/surface.ts";
import { random, makeRocks } from "../world/layout.ts";
import type { Resources } from "./resources.ts";
import {createGroundMaterial} from './ground-material.ts';
import {createStoneSurface} from './ground-surface.ts';
import {fieldRockGeometry,placeFieldRock} from './ground-rocks.ts';
import {createGorgeDebris} from './gorge-debris.ts';
import {createRoadDebris} from './road-debris.ts';
export function createTerrain(r: Resources) {
  const nx = (WORLD.maxX - WORLD.minX) / WORLD.step,
    nz = (WORLD.maxZ - WORLD.minZ) / WORLD.step;
  const geo = r.geometry('r5-closed-adaptive-terrain',buildClosedTerrain);
  const mat = paintSceneryTrails(createGroundMaterial(r));
  const stone=createStoneSurface(r,0xffffff,true);
  stone.name='sealed-rock-volume-sides';
  const ground = new THREE.Mesh(geo, [mat,stone]);
  ground.receiveShadow = true;
  ground.castShadow = true;
  ground.name = "authoritative-surface";
  const water = new THREE.Mesh(
    r.geometry("stream-water-v2", () => {
      const strip = new THREE.PlaneGeometry(
        WORLD.riverHalfWidth * 2,
        WORLD.maxZ - WORLD.minZ,
        6,
        nz,
      );
      const vertices = strip.getAttribute("position"),depths=new Float32Array(vertices.count);
      for (let i = 0; i < vertices.count; i++) {
        const z = -vertices.getY(i) + (WORLD.minZ + WORLD.maxZ) / 2;
        const x=vertices.getX(i)+riverX(z);
        vertices.setXYZ(i,x,0,z);
        depths[i]=Math.max(0,WORLD.waterY-heightAt(x,z));
      }
      strip.setAttribute("streamDepth",new THREE.BufferAttribute(depths,1));
      strip.computeVertexNormals();
      return strip;
    }),
    r.own(
      new THREE.MeshStandardMaterial({
        color: PALETTE.water,
        roughness: 0.38,
        metalness: 0,
        transparent: true,
        opacity: 0.9,
      }),
    ),
  );
  water.position.y = WORLD.waterY;
  water.name = "stream-water-layer";
  water.receiveShadow = true;
  return { ground, water };
}
export function createScenery(r: Resources) {
  const group = new THREE.Group(),
    rng = random(20261029);
  const rock = r.geometry("field-rock-close", fieldRockGeometry);
  const rockMat = createStoneSurface(r,PALETTE.rock);
  const dummy = new THREE.Object3D();
  const rocks = makeRocks();
  const rockInstances = r.own(new THREE.InstancedMesh(rock, rockMat, rocks.length));
  rocks.forEach((p, i) => {
    placeFieldRock(dummy,p.x,p.z,p.scale,p.rotation,heightAt);
    rockInstances.setMatrixAt(i, dummy.matrix);
  });
  rockInstances.castShadow = true;
  rockInstances.receiveShadow = true;
  rockInstances.computeBoundingSphere();
  group.add(rockInstances,createGorgeDebris(r),createRoadDebris(r));
  // Sparse low flower groups, shared geometry/material, no high-frequency leaf textures.
  const flowerGeo = r.geometry(
    "flower",
    () => new THREE.IcosahedronGeometry(0.13, 0),
  );
  const flowers = new THREE.InstancedMesh(
    flowerGeo,
    r.material("#f3df9b", 0.8),
    90,
  );
  let flowerCount = 0;
  for (let i = 0; i < 1600 && flowerCount < 90; i++) {
    const x = -61 + rng() * 80,
      z = -55 + rng() * 119;
    if (pathDistance(x, z) < 4 || Math.abs(x - riverX(z)) < 8) continue;
    dummy.position.set(x, heightAt(x, z) + 0.18, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.6 + rng());
    dummy.updateMatrix();
    flowers.setMatrixAt(flowerCount++, dummy.matrix);
  }
  flowers.count = flowerCount;
  group.add(flowers);
  return { group };
}
