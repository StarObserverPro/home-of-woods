/** Same real-game review, scoped to grounded logs and projected crown detail. */
import {fileURLToPath} from 'node:url';

process.env.ROCK_REVIEW_BOOKMARKS ??= fileURLToPath(new URL('./forest-next-bookmarks.json', import.meta.url));
process.env.ROCK_REVIEW_VIEWS ??= 'understory,regenerationTerrace,branches,regenerationEdge,overview,edge';
process.env.ROCK_REVIEW_NO_POST_VIEW ??= 'regenerationTerrace';
process.env.ROCK_REVIEW_TURN_VIEW ??= 'edge';
process.env.ROCK_REVIEW_SCALE_VIEW ??= 'edge';
process.env.ROCK_REVIEW_SCALE_STEPS ??= '5';
process.env.ROCK_EVIDENCE_DIR ??= '/tmp/how-forest-next-review';

await import('./rocks-review.mjs');
