/** Preserve the original text, favouring paragraph and sentence ends over mid-clause breaks. */
export function readingPages(text:string,limit:number):string[]{
  if(!Number.isInteger(limit)||limit<1)throw new RangeError('Invalid page size');
  const chars=Array.from(text);
  const pages:string[]=[];
  for(let start=0;start<chars.length;){
    let end=Math.min(chars.length,start+limit);
    if(end<chars.length){
      const lower=start+Math.ceil(limit/2);
      for(const boundary of [/[。！？…\n]/u,/[，、；]/u]){
        let stop=end;
        while(stop>=lower&&!boundary.test(chars[stop-1]))stop--;
        if(stop>=lower){end=stop;break;}
      }
      // Avoid stranding punctuation or a closing quote at the start of a page.
      while(end<chars.length&&/[。！？，、；”’」』）…\n]/u.test(chars[end]))end++;
    }
    pages.push(chars.slice(start,end).join(''));
    start=end;
  }
  return pages.length?pages:[''];
}
