import {Help} from './Hints.tsx';
import {useId} from 'react';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import './rarity-vfx-controls.css';

const choices:readonly {id:WhimsyMode;label:string;detail:string}[]=[
  {id:'full',label:'完整',detail:'衣物特效与器具的短表演'},
  {id:'simple',label:'轻量',detail:'只保留较小的奇趣动作'},
  {id:'off',label:'关闭',detail:'停用额外表演，普通使用照常进行'},
];
export function WhimsyControls({mode,onChange,disabled=false,notice=''}:{mode:WhimsyMode;onChange:(mode:WhimsyMode)=>void;disabled?:boolean;notice?:string}){
  const id=useId();
  return <fieldset className="rarity-vfx-controls" disabled={disabled}>
    <legend>奇趣动作<Help label="奇趣动作说明" text="完整模式会展示衣物特效和器具的小表演。轻量模式只保留小动作，关闭后仍可正常使用器具。"/></legend>
    <div className="rarity-vfx-options">{choices.map(choice=><label key={choice.id} data-hint={choice.detail} className={mode===choice.id?'is-selected':undefined}>
      <input type="radio" aria-description={choice.detail} name={id} value={choice.id} checked={mode===choice.id} onChange={()=>onChange(choice.id)}/><span>{choice.label}</span>
    </label>)}</div>
    {notice&&<small role="status">{notice}</small>}
  </fieldset>;
}
