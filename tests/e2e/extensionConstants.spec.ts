import { test, expect } from './browser'
import { notebook } from './notebook'

test('extension pages and workers use Chrome constants to query windows, group a tab and find downloads', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `
    chrome.runtime.onMessage.addListener((_,sender,respond)=>{
      ;(async()=>{
        const [tab]=await chrome.tabs.query({currentWindow:true,active:true,windowType:chrome.windows.WindowType.NORMAL})
        if(!tab||tab.id===chrome.tabs.TAB_ID_NONE)throw Error('Missing tab')
        const id=await chrome.tabs.group({tabIds:tab.id})
        await chrome.tabGroups.update(id,{title:'Guide',color:chrome.tabGroups.Color.CYAN})
        const [group]=await chrome.tabGroups.query({color:chrome.tabGroups.Color.CYAN})
        const files=await chrome.downloads.search({state:chrome.downloads.State.COMPLETE})
        respond({type:chrome.windows.WindowType.NORMAL, color:group.color,files:files.length,
          cancelled:chrome.downloads.InterruptReason.USER_CANCELED,
          progress:chrome.downloads.State.IN_PROGRESS,context:chrome.contextMenus.ContextType.LINK})
      })().catch(error=>respond({error:String(error)}))
      return true
    })
  `,
    ['tabs', 'tabGroups', 'downloads', 'contextMenus'],
  )
  const result = await panel.evaluate(async () => {
    // Several enum objects have only union types in @types/chrome.
    const windows = await chrome.windows.getAll({
      windowTypes: [Reflect.get(chrome.windows, 'WindowType').NORMAL],
    })
    const update = await chrome.runtime.sendMessage('arrange')
    return {
      windows: windows.map((w) => w.type),
      tab: chrome.tabs.TAB_ID_NONE,
      index: Reflect.get(chrome.tabs, 'TAB_INDEX_NONE'),
      colors: Object.keys(Reflect.get(chrome.tabGroups, 'Color')),
      legacy: Reflect.get(chrome.tabGroups, 'ColorEnum').CYAN,
      conflict: Reflect.get(chrome.downloads, 'FilenameConflictAction').UNIQUIFY,
      update,
    }
  })
  expect(result).toEqual({
    windows: ['normal'],
    tab: -1,
    index: -1,
    colors: ['BLUE', 'CYAN', 'GREEN', 'GREY', 'ORANGE', 'PINK', 'PURPLE', 'RED', 'YELLOW'],
    legacy: 'cyan',
    conflict: 'uniquify',
    update: {
      type: 'normal',
      color: 'cyan',
      files: 0,
      cancelled: 'USER_CANCELED',
      progress: 'in_progress',
      context: 'link',
    },
  })
  await expect(d.page.locator('.today-group').filter({ hasText: 'Guide' })).toBeVisible()
  expect(await d.guest('typeof globalThis.chrome?.tabs')).toBe('undefined')
})
