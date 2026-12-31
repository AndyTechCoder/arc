import { test, expect } from './browser'
import { systemSymbols, type SystemSymbolName } from '../../src/shared/systemSymbols'
const names = ["commandPin","commandReset","commandArchive","commandNext","commandFile","commandImport","commandInspect","commandLight","commandWindow","commandUndo","commandHammer","commandPrivacy","commandTaskManager","commandVertical","commandUndo","commandSplit","commandInfo","commandArchive","commandReload","commandRestore","commandHelp","commandSupport","commandKeyboard","commandGear","commandTerminal","commandGear","commandNextSpace","commandInfo","commandPlus","commandSplit","commandTerminal","commandReset","commandTrash","commandProfile","commandReveal","commandBrush","commandClose","commandSource","commandRename","commandPinTo","commandHeart","commandVideo","commandDownload","commandVertical","commandGear","commandCamera","commandExtensions","commandSidebar","commandWindows","commandSave","commandBrush","commandRoutes","commandNewWindow","commandArchive","commandSidebar","commandStar","commandGear","commandClear","commandPrevious","commandWindow","commandGift","commandShare","commandRename","commandPortrait","commandContact","commandNetwork","commandBrush","commandEasel","commandCopy","commandMute","commandExpand","commandDark","commandNext","commandSplit","commandGear","commandSelect","commandGear","commandCollapse","commandTrash","commandGear","commandMinimize","commandNewSpace","commandSidebar","commandWindows","commandPrivacy","commandMedia","commandFile","commandReload","commandFile","commandDuplicate","commandZoomOut","commandCast","commandPaste","commandToolbar","commandExport","commandWindows","commandQuit","commandKey","commandHelp","commandCopy"] as SystemSymbolName[]
test('Mac command symbol optical samples', async ({ desktop: d }, info) => {
  await d.skip()
  const p = d.page
  const variations = Array.from({length:40},(_,idx)=>('commandTest'+idx) as SystemSymbolName)
  for(const sample of [1,2,3,4]) {
    const scale=sample%2?1:2
    const missed = await p.evaluate(async ({names,systemSymbols,scale})=>{
      const {systemMasks} = await window.arc.request('bootstrap')
      document.querySelector('#tile-sheet')?.remove()
      const host = document.createElement('div')
      host.id='tile-sheet'
      host.style.cssText='position:fixed;inset:0 auto auto 120px;background:#28272b;width:560px;height:560px;z-index:2147483645;display:grid;grid-template-columns:repeat(10,56px);grid-template-rows:repeat(10,56px);place-items:center;'
      const missed:string[]=[]
      for(const name of names){
        const src = systemMasks?.[name]
        const [, , , w, h] = systemSymbols[name]
        const row = document.createElement('div')
        row.className='result-icon result-command'
        row.style.cssText='--panel-rgb:255 255 255;display:grid;place-items:center;width:'+24*scale+'px;height:'+24*scale+'px;border-radius:'+6*scale+'px;'
        if(src) {
          const mark=document.createElement('span')
          mark.style.cssText='display:inline-block;background:currentColor;mask-size:100% 100%'
          mark.style.width=w*scale+'px'
          mark.style.height=h*scale+'px'
          mark.style.maskImage='url("'+src+'")'
          row.append(mark)
        } else missed.push(name)
        host.append(row)
      }
      document.body.append(host)
      return [...new Set(missed)]
    },{names:sample<=2?names:variations,systemSymbols,scale})
    console.log("Arc sample missing:",JSON.stringify(missed))
    await expect(p.locator('#tile-sheet')).toBeVisible()
    await p.mouse.move(723,599)
    await d.snap(info.outputPath('action-grid-'+sample+'.png'))
  }
})
