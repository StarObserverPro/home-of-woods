// Each case names an existing browser entry and its actual inputs. Cases within
// a topic share one browser install and run sequentially because they own ports.
function review(entry, output, env = {}, dist = false, minutes = 20) {
  return { entry, output, env, dist, minutes };
}

const cabin = (suite, viewport) => ({
  ...review('cabin-interior-browser', 'CABIN_EVIDENCE_DIR', { CABIN_AUDIT_FLOWS: viewport }, true),
  args: [suite],
});
const actor = (viewport, production = false) => review('character-browser', 'CHARACTER_EVIDENCE_DIR', {
  CHARACTER_REVIEW_MODE: production ? 'production' : 'inspection', CHARACTER_REVIEW_VIEWPORT: viewport,
}, production, production ? 10 : viewport === 'mobile' ? 15 : 20);
const creek = flow => review('creek-browser', 'EVIDENCE_DIR', { REVIEW_FLOW: flow });
const east = flow => review('east-bank-ci', 'EVIDENCE_DIR', { TEST_FLOW: flow });
const rocks = suite => review('rocks-review', 'ROCK_EVIDENCE_DIR', {
  ROCK_REVIEW_SUITE: suite, ROCK_REVIEW_CONTACT: '1',
});
const tent = suite => review('tent-review', 'TENT_EVIDENCE_DIR', { TENT_REVIEW_SUITE: suite }, true, 30);

export const portable = {
  cabin: {
    testScripts: ['test:cabin'], cabinAssets: true,
    cases: { desktop: cabin('audit', 'desktop'), phone: cabin('audit', 'phone'),
      landscape: cabin('audit', 'landscape'), portal: cabin('portal', 'portal') },
  },
  character: {
    tests: [
      'character-liveliness', 'character-contact', 'character-wardrobe', 'character-surfaces', 'character-j01-surfaces',
      'character-equipment', 'character-review-fixture', 'wardrobe', 'forest-expedition-work-contact', 'neighbour*',
      'local-character-*', 'online-character-loading', 'entry-models', 'model-loading-failure', 'seated-skin-contact',
      'housing-contact', 'tent-portal', 'character-action-timing', 'broom-presentation', 'meal-curtain-scene',
      'evening-p2', 'east-bank',
    ],
    cases: {
      production: actor('all', true), desktop: actor('desktop'), mobile: actor('mobile'),
      surfaces: review('character-surfaces-browser', 'CHARACTER_SURFACES_EVIDENCE_DIR'),
      wardrobe: review('wardrobe-browser', 'CHARACTER_EVIDENCE_DIR', {}, false, 5),
      materials: review('character-material-browser', 'CHARACTER_MATERIAL_EVIDENCE_DIR'),
    },
  },
  creek: {
    tests: ['creek*', 'rock-geometry', 'rock-layout', 'terrain-relief', 'gravel-bar-traversal', 'understory-submission'],
    cases: { desktop: creek('desktop'), mobile: creek('mobile') },
  },
  'east-bank': {
    tests: ['east-bank'], filePatterns: ['tests/east-bank*.test.mjs'],
    cases: { smoke: east('smoke'), travel: east('travel'), haul: east('haul'), mobile: east('mobile') },
  },
  fox: {
    tests: ['wildlife*', 'fox-expression'],
    cases: { game: review('fox-review', 'FOX_EVIDENCE_DIR', {}, true) },
  },
  lighting: {
    tests: ['local-occlusion*', 'cabin-interior'], cabinAssets: true,
    cases: { game: review('lighting-review', 'LIGHTING_EVIDENCE_DIR', {}, true, 35) },
  },
  navigation: { testScripts: ['test:navigation'], cases: { game: review('navigation-browser', 'NAVIGATION_EVIDENCE_DIR', {}, false, 25) } },
  rocks: {
    tests: ['rock-geometry', 'rock-layout', 'rock-contact', 'ground-surface', 'outdoor-shadows', 'understory-submission', 'movement', 'terrain'],
    cases: { desktop: rocks('desktop'), phone: rocks('phone') },
  },
  shadows: {
    tests: ['*shadow*', 'local-occlusion*', 'foot-contact-anchors', 'forest-expedition-lighting'],
    cases: { game: review('shadow-rules-review', 'SHADOW_RULES_EVIDENCE_DIR') },
  },
  tent: {
    tests: ['tent*', 'interior-materials'], ui: true,
    cases: { material: tent('material'), desktop: tent('desktop'), phone: tent('phone') },
  },
  timber: {
    tests: ['timber-surface'], ui: true,
    cases: { integration: review('timber-integration-browser', 'TIMBER_EVIDENCE_DIR', {}, true, 25) },
  },
  'wood-tone': {
    tests: ['wood-tones', 'wood-grain', 'local-occlusion*', 'cabin-interior'],
    cases: { game: review('wood-tone-browser', 'WOOD_EVIDENCE_DIR') },
  },
};
