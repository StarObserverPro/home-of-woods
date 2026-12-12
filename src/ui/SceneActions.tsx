import type {ComponentProps, KeyboardEvent} from 'react';
import {GameIcon} from './GameIcon.tsx';
import {TimberButton} from './timber/components.tsx';
import type {ArtIconName} from './art-icons.ts';
import './scene-actions.css';

type ActionProps=ComponentProps<typeof TimberButton>&{icon?:ArtIconName;shortcut?:1|2};

/** Only the short action is clickable. Readable context belongs beside it. */
export function SceneAction({icon,shortcut,children,className='',...props}:ActionProps){
  return <TimberButton {...props} className={`scene-action ${className}`} aria-keyshortcuts={shortcut?.toString()}>
    {shortcut&&<kbd aria-hidden="true">{shortcut}</kbd>}
    {icon&&<GameIcon name={icon} size={26}/>}
    <span>{children}</span>
  </TimberButton>;
}

/** Scoped to the active window. Never take numbers from a text field or a composition. */
export function onChoiceKey(event:KeyboardEvent<HTMLElement>){
  if(event.defaultPrevented||event.repeat||event.nativeEvent.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||
    (event.key!=='1'&&event.key!=='2')||!(event.target instanceof HTMLElement)||
    event.target.closest('input,select,textarea,[contenteditable]'))return;
  const button=event.currentTarget.querySelector<HTMLButtonElement>(`button[aria-keyshortcuts="${event.key}"]`);
  if(!button||button.disabled||!button.checkVisibility({visibilityProperty:true}))return;
  event.preventDefault();
  button.click();
}

export function ActionLine({icon,title,detail,children}:{
  icon:ArtIconName;title:string;detail?:React.ReactNode;children:React.ReactNode;
}){
  return <div className="scene-line" data-ui-grid="row">
    <GameIcon name={icon} size={36}/>
    <div><strong>{title}</strong>{detail&&<p>{detail}</p>}</div>
    {children}
  </div>;
}
