import { app } from 'electron'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite } from './atomic'
import { windows, send, type WindowContext } from './windows'
import type { CookieControls } from '../shared/bridge'

const feature = 'ForceThirdPartyCookieBlockingEnabled'
let state:CookieControls
let file:string
// This is an app-wide Chromium feature. Read the small machine-local
// choice before startup, independent of any workspace or imported data.
export function startCookieControls(home:string) {
  file=join(home,'Third-party cookies')
  let saved=false
  try{
    const stat=lstatSync(file)
    saved=!stat.isFile() || stat.size!==1 || stat.nlink!==1 || readFileSync(file,'utf8')!=='0'
  }catch(error){
    // Only a missing preference is a fresh install. An unreadable or
    // malformed file must not silently remove the user's protection.
    saved=(error as NodeJS.ErrnoException).code!=='ENOENT'
  }
  const enabled=app.commandLine.getSwitchValue('enable-features')
  const disabled=app.commandLine.getSwitchValue('disable-features')
  const includes=(value:string,name:string)=>value.split(',').some(v=>v.trim().split(/[<:]/,1)[0]===name)
  const off=includes(disabled,feature)||includes(disabled,'ThirdPartyStoragePartitioning')
  const on=includes(enabled,feature)
  const active=!off&&(saved||on)
  if(active&&!on)app.commandLine.appendSwitch('enable-features',[enabled,feature].filter(Boolean).join(','))
  state={active,blocked:active,managed:on||off}
}

export function cookieControls(ctx:WindowContext,value?:boolean){
  if(ctx.options.mode!=='browser')throw Error('Use a regular browser window to manage third-party cookies.')
  if(value===undefined)return state
  if(typeof value!=='boolean'||state.managed)throw Error('This browser’s launch options control third-party cookies.')
  if(value===state.blocked)return state
  try{
    atomicWrite(file,value?'1':'0')
  }catch{
    throw Error('Couldn’t save the third-party cookie preference.')
  }
  state={...state,blocked:value}
  for(const win of windows.values())if(win.options.mode==='browser')send(win,'cookieControlsChanged',state)
  return state
}