import type { Desktop } from './browser'

// Trigger a real user gesture. Report the browser's decision only, keeping
// display and activity data out of the test process and the artifacts.
export async function askSiteAccess(d: Desktop, permission: 'idle-detection' | 'window-management') {
  const request =
    permission === 'window-management'
      ? "window.getScreenDetails().then(() => 'granted')"
      : 'IdleDetector.requestPermission()'
  await d.guest(`(() => {
    window.answer = null
    const button = document.createElement('button')
    button.id = 'ask'
    button.textContent = 'Request access'
    button.onclick = () => ${request}.then(value => window.answer = value, error => window.answer = error.name)
    document.body.replaceChildren(button)
  })()`)
  await d.guestClick('#ask')
}
