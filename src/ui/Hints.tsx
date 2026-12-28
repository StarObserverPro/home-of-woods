import {TimberButton} from './timber/components.tsx';
import './hints.css';

/** Descriptions can be read without changing the current selection or panel. */
export function Help({label,text,className=''}:{label:string;text:string;className?:string}) {
  return <TimberButton className={'how-help '+className} emphasis="quiet" aria-label={label}
    aria-description={text} data-help="" data-hint={text} aria-expanded={false}>?</TimberButton>;
}

/** One top-layer tooltip per active game root. It also works inside the pause dialog.
 * Plain hints never consume an action. Help and cost buttons can pin their own hint. */
export function mountHints(root:HTMLElement){
  const doc=root.ownerDocument,win=doc.defaultView!;
  const tip=doc.createElement('div');
  tip.className='how-hint';
  tip.popover='manual';
  tip.setAttribute('role','tooltip');
  tip.setAttribute('data-timber-surface','badge');
  tip.setAttribute('data-timber-material','recess');
  let current:HTMLElement|null=null,pinned=false,tabbing=false,timer=0;
  const events=new AbortController();
  const capture={capture:true,signal:events.signal};
  const find=(target:EventTarget|null)=>{
    if(!(target instanceof Element)||!root.contains(target))return null;
    return target.closest<HTMLElement>('[data-hint]');
  };
  const hide=()=>{
    win.clearTimeout(timer);
    observer.disconnect();
    if(pinned)current?.setAttribute('aria-expanded','false');
    current=null;pinned=false;
    if(tip.matches(':popover-open'))tip.hidePopover();
    tip.remove();
  };
  function place(){
    if(!current)return;
    if(!current.isConnected||current.closest('[inert]')||!current.checkVisibility({visibilityProperty:true})){
      hide();return;
    }
    const anchor=current.getBoundingClientRect();
    const panel=current.closest('[role="dialog"],dialog,.expedition-target')?.getBoundingClientRect();
    const style=win.getComputedStyle(root),gap=8;
    const edge=(side:string)=>parseFloat(style.getPropertyValue('padding-'+side))||parseFloat(style.getPropertyValue('--how-frame-inset'))||gap;
    const left=edge('left'),top=edge('top'),right=win.innerWidth-edge('right'),bottom=win.innerHeight-edge('bottom');
    const width=tip.offsetWidth,height=tip.offsetHeight;
    const beside=panel&&current.hasAttribute('data-help');
    let x=Math.max(left,Math.min(right-width,anchor.x+(anchor.width-width)/2));
    let y=anchor.top-height-gap;
    if(beside&&panel.left-gap-width>=left){
      x=panel.left-gap-width;
      y=anchor.y+(anchor.height-height)/2;
    }else if(beside&&panel.bottom+gap+height<=bottom)y=panel.bottom+gap;
    else if(beside&&panel.top-gap-height>=top)y=panel.top-gap-height;
    else if(y<top)y=anchor.bottom+gap;
    tip.style.left=x+'px';tip.style.top=Math.max(top,Math.min(y,bottom-height))+'px';
  }
  const observer=new MutationObserver(()=>{
    if(!current?.isConnected||current.dataset.hint!==tip.textContent)hide();
    else place();
  });
  const show=(node:HTMLElement,pin:boolean)=>{
    hide();
    if(!node.isConnected||!node.dataset.hint)return;
    current=node;pinned=pin;
    if(pin)node.setAttribute('aria-expanded','true');
    tip.toggleAttribute('data-pinned',pin);
    tip.textContent=node.dataset.hint;
    (node.closest('dialog[open]')??root).append(tip);
    tip.showPopover();
    place();
    observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['data-hint','inert','hidden','open']});
  };
  root.addEventListener('pointerover',e=>{
    const node=find(e.target);
    if(e.pointerType==='touch'||e.buttons||pinned||!node||node.closest('[data-hint-trigger="click"]')||find(e.relatedTarget)===node)return;
    win.clearTimeout(timer);
    timer=win.setTimeout(()=>show(node,false),300);
  },capture);
  root.addEventListener('pointerout',e=>{
    if(!pinned&&find(e.target)!==find(e.relatedTarget))hide();
  },capture);
  root.addEventListener('focusin',e=>{
    const node=find(e.target);
    if(node===current&&pinned)return;
    hide();
    if(tabbing&&node?.matches(':focus-visible')&&!node.closest('[data-hint-trigger="click"]'))show(node,false);
  },capture);
  root.addEventListener('focusout',e=>{if(find(e.target)===current)hide();},capture);
  win.addEventListener('keydown',e=>{
    tabbing=e.key==='Tab';
    if(!current)return;
    if(e.key==='Escape'){
      if(pinned){e.preventDefault();e.stopImmediatePropagation();}
      hide();
    }else if(e.key==='Tab')hide();
  },capture);
  win.addEventListener('pointerdown',e=>{
    tabbing=false;
    win.clearTimeout(timer);
    if(!current)return;
    if(e.target===tip){e.preventDefault();e.stopImmediatePropagation();return;}
    if(find(e.target)===current&&current.hasAttribute('data-help'))return;
    // A tap in the world dismisses help before it can move the player or close its window.
    if(pinned&&e.target instanceof Element&&!e.target.closest('button,summary,select,input,label,a')){
      e.preventDefault();e.stopImmediatePropagation();
    }
    hide();
  },capture);
  win.addEventListener('click',e=>{
    if(e.target===tip){e.preventDefault();e.stopImmediatePropagation();hide();}
  },capture);
  root.addEventListener('click',e=>{
    const node=find(e.target);
    if(!node?.hasAttribute('data-help'))return;
    if(node===current&&pinned)hide();else show(node,true);
  },capture);
  win.addEventListener('resize',hide,capture);
  doc.addEventListener('scroll',hide,capture);
  return ()=>{events.abort();hide();};
}
