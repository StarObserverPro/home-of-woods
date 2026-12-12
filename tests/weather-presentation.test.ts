import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Resources } from '../src/scene/resources.ts';
import { createWeatherPresentation } from '../src/scene/weather-presentation.ts';
import { createGroundMaterial } from '../src/scene/ground-material.ts';
import { paintSceneryTrails } from '../src/scene/trail-material.js';

test('the production ground and trail finish before snow and dampness enter lighting', () => {
  const owner = new Resources();
  const weather = createWeatherPresentation(owner, new THREE.Scene(), new Map());
  const ground = paintSceneryTrails(createGroundMaterial(owner));
  weather.bindMaterial(ground, 'ground');
  const standard = THREE.ShaderLib.standard;
  const shader = {vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(standard.uniforms)};
  ground.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  const fragment = shader.fragmentShader;
  const base = fragment.indexOf('diffuseColor.rgb=surfaceColor');
  const snow = fragment.indexOf('float howSnowMask=');
  const lighting = fragment.indexOf('#include <lights_physical_fragment>');
  assert.ok(base >= 0 && base < snow && snow < lighting);
  weather.setWeather({wind:.8,cloud:1,rain:0,snowfall:.9,snow:.75,puddles:0,wetness:.3}, 0);
  assert.equal(shader.uniforms.howSnow.value, .75);
  assert.equal(shader.uniforms.howWetness.value, .3);
  weather.dispose(); owner.dispose();
});

test('both near and wide precipitation stay populated at light and heavy density, including the phone draw range', () => {
  const owner = new Resources(), scene = new THREE.Scene();
  const weather = createWeatherPresentation(owner, scene, new Map());
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-35, 5, 7);
  for (const mobile of [true, false]) {
    for (const [name, stride] of [['nearby-rain', 2], ['nearby-snowflakes', 1]] as const) {
      const isRain = stride === 2;
      weather.setWeather({wind:.84,cloud:1,rain:isRain ? .9 : 0,snowfall:isRain ? 0 : .9,snow:0,puddles:0,wetness:0}, 0);
      weather.update(0, 0, {x:-35,z:2}, camera, mobile, false);
      const pool = scene.getObjectByName(name) as THREE.Points | THREE.LineSegments;
      const geometry = pool.geometry;
      const scales = geometry.getAttribute('volumeScale'), density = geometry.getAttribute('density');
      const floor = geometry.getAttribute('floorHeight');
      const counts = [{light:0,heavy:0},{light:0,heavy:0}];
      for (let i = 0; i < geometry.drawRange.count; i += stride) {
        const bucket = counts[scales.getX(i) < 1 ? 0 : 1];
        if (density.getX(i) <= .2) bucket.light++;
        if (density.getX(i) <= .8) bucket.heavy++;
        assert.ok(Number.isFinite(floor.getX(i)));
        if (isRain) {
          assert.equal(scales.getX(i), scales.getX(i + 1));
          assert.equal(floor.getX(i), floor.getX(i + 1));
        }
      }
      for (const {light,heavy} of counts) assert.ok(light > 0 && heavy > light);
      const stats = weather.stats();
      const coverage = isRain ? stats.rain : stats.snowfall;
      assert.ok(coverage.bins.every(count => count > 0));
      const nearBins = [5, 6, 9, 10].reduce((sum, bin) => sum + coverage.bins[bin], 0);
      assert.ok(nearBins > coverage.admitted / 2);
      assert.equal((pool.material as THREE.ShaderMaterial).uniforms.uWind.value, .84);
    }
  }
  weather.dispose(); owner.dispose();
});
