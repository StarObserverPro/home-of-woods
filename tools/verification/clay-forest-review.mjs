/** Run the existing actual-game review with a reproducible forest-detail contract. */
import {fileURLToPath} from 'node:url';

process.env.ROCK_REVIEW_BOOKMARKS ??= fileURLToPath(new URL('./clay-forest-bookmarks.json', import.meta.url));
process.env.ROCK_REVIEW_VIEWS ??= 'understory,regenerationTerrace,branches,rocksDetail,regenerationEdge,overview';
process.env.ROCK_REVIEW_NO_POST_VIEW ??= 'understory';
process.env.ROCK_REVIEW_TURN_VIEW ??= 'understory';
process.env.ROCK_REVIEW_GROUND_VIEW ??= 'rocksDetail';
process.env.ROCK_EVIDENCE_DIR ??= '/tmp/how-clay-forest-review';

await import('./rocks-review.mjs');
