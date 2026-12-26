const { app, BrowserWindow, dialog } = require('electron')
app.whenReady().then(async () => {
  const parent = new BrowserWindow({ width: 800, height: 600, show: true })
  await parent.loadURL('about:blank')
  const before = Date.now()
  const abort = new AbortController()
  setTimeout(() => abort.abort(), 1500)
  console.log('Showing a question with Electron')
  const answer = await dialog.showMessageBox(parent, {
    type: 'question',
    message: 'Keep this example?',
    detail: 'This test asks a question and then cancels automatically.',
    buttons: ['Cancel', 'Keep'],
    defaultId: 0,
    cancelId: 0,
    signal: abort.signal,
  })
  console.log('Cancelled after', Date.now() - before, 'ms. Response', answer.response)
  app.exit(answer.response === 0 ? 0 : 1)
}).catch(e => {
  console.error(e.message)
  app.exit(1)
})
