import test from 'node:test';
import assert from 'node:assert/strict';
import {FOREST_STORIES} from '../src/content/forest-stories.ts';
import {readingPages} from '../src/ui/reading-pages.ts';

test('reading pauses at sentences, then clauses, keeping quotes and punctuation together',()=>{
  assert.deepEqual(readingPages('山羊停下了。风又吹来。',8),['山羊停下了。','风又吹来。']);
  assert.deepEqual(readingPages('他问：“冷吗？”窗外下着雪。',6),['他问：“冷吗？”','窗外下着雪。']);
  assert.deepEqual(readingPages('沿溪走到桥边，便能看见营火。',9),['沿溪走到桥边，','便能看见营火。']);
});

test('book pages survive reflow without dropping punctuation, line breaks or words',()=>{
  for(const story of FOREST_STORIES){
    for(const text of story.pages){
      for(const size of [64,82,96]){
        const pages=readingPages(text,size);
        assert.equal(pages.join(''),text);
        assert.ok(pages.every(page=>page.trim().length>0));
        assert.ok(pages.slice(1).every(page=>!/^[。！？，、；”’」』）…]/u.test(page)));
      }
    }
  }
});

test('long text without punctuation splits at code point boundaries and always advances',()=>{
  assert.deepEqual(readingPages('木🌲森山',2),['木🌲','森山']);
  assert.deepEqual(readingPages('',2),['']);
  for(const invalid of [0,-1,NaN,0.5])assert.throws(()=>readingPages('松',invalid),RangeError);
});
