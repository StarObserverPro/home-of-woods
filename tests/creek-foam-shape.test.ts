import test from 'node:test';
import assert from 'node:assert/strict';
import { CREEK_FOAM } from '../src/content/creek-foam.ts';
import { foamClusterCoordinates, foamClusterIdentity, sampleFoamCluster } from '../src/scene/creek-foam-shape.ts';

test('broad cluster shapes keep open water around the swept band and between consecutive emissions', () => {
  const signatures = new Set<string>();
  for (const seed of [0, .17, .531, .93]) for (let pulse = -3; pulse < 5; pulse++) {
    let area = 0, mirrorDifference = 0;
    const samples: number[] = [];
    for (let row = 0; row <= 120; row++) for (let col = 0; col <= 100; col++) {
      const x = -1 + col / 50, y = -1.5 + row / 40;
      const coverage = sampleFoamCluster(x, y, seed, pulse);
      assert.ok(Number.isFinite(coverage) && coverage >= 0 && coverage <= 1);
      if (Math.abs(x) >= .99 || Math.abs(y) >= 1.36) assert.equal(coverage, 0,
        'a complete raft clears its wet-ribbon sides and pulse-recycling seam');
      area += coverage * .02 * .025;
      mirrorDifference += Math.abs(coverage - sampleFoamCluster(-x, y, seed, pulse)) * .02 * .025;
      if (row % 6 === 0 && col % 5 === 0) samples.push(Math.round(coverage * 10));
    }
    assert.ok(area > 1.3 && area < 2.3, 'rafts retain a broad readable body and substantial open water');
    assert.ok(mirrorDifference / area > .15, 'the whole silhouette is not a centred ellipse');
    assert.ok(sampleFoamCluster(0, 0, seed, pulse) > .8, 'existing centre/peak-opacity diagnostics remain representative');
    signatures.add(samples.join(''));
  }
  assert.ok(signatures.size >= 24, 'the actual sampled silhouettes vary across paths and successive emissions');
});

test('a raft retains its shape along transport and direct seeks, with no visible identity jump at recycling', () => {
  for (const period of [1.23, 1.7, 2.1]) for (const phase of [0, .38, 4.2]) {
    for (const seconds of [-2, 0, 1.4, 999.7]) {
      const travel = 2.4, first = foamClusterCoordinates(seconds, travel, phase, period);
      for (const delta of [.13, .57, 1.2]) {
        const next = foamClusterCoordinates(seconds + delta, travel + delta, phase, period);
        assert.equal(next.pulse, first.pulse);
        assert.ok(Math.abs(next.local - first.local) < 1e-11);
        for (const lateral of [-.7, -.2, .3, .75]) assert.ok(Math.abs(
          sampleFoamCluster(lateral, next.local, .37, next.pulse)
          - sampleFoamCluster(lateral, first.local, .37, first.pulse)) < 1e-10,
        'the pattern moves with emission time rather than flickering at a fixed world position');
      }
      assert.deepEqual(foamClusterCoordinates(seconds, travel, phase, period), first);
    }
    const seam = period * 3 - phase + 2.4;
    for (const delta of [-1e-5, 0, 1e-5]) {
      const coords = foamClusterCoordinates(seam + delta, 2.4, phase, period);
      for (const x of [-.75, 0, .75]) assert.equal(sampleFoamCluster(x, coords.local, .37, coords.pulse), 0);
    }
  }
  assert.ok(1.36 < .5 / CREEK_FOAM.pulseHalfWidth, 'invisible padding surrounds every pulse-index boundary');
  assert.notDeepEqual(foamClusterIdentity(.37, 0), foamClusterIdentity(.37, 1));
});

test('unresolved small pieces fade smoothly instead of becoming isolated high-alpha pixels', () => {
  const integrated = (footprint: number) => {
    let sum = 0;
    for (let y = -1.2; y <= 1.2; y += .04) for (let x = -.95; x <= .95; x += .04)
      sum += sampleFoamCluster(x, y, .37, 0, footprint);
    return sum;
  };
  const resolved = integrated(.01), smaller = integrated(.25), subpixel = integrated(.65), gone = integrated(1.2);
  assert.ok(smaller > resolved * .3 && smaller < resolved, 'the broad body survives after its tiny separated piece fades');
  assert.ok(subpixel < resolved * .1 && subpixel > 0, 'subpixel groups retain only low-contrast coverage');
  assert.equal(gone, 0);
  for (let footprint = .01; footprint < 1.2; footprint += .02) {
    const a = sampleFoamCluster(.1, .1, .37, 0, footprint);
    const b = sampleFoamCluster(.1, .1, .37, 0, footprint + .001);
    assert.ok(Math.abs(a - b) < .02, 'resolution changes do not switch a lobe on/off abruptly');
  }
});
