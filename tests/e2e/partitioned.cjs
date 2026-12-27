// The Playwright 1.66 Electron loader explicitly disables storage
// partitioning. Restore Chromium's default for this test alone, before
// loading the regular browser entry point. Keep all other switches.
const { app } = require('electron')
const { join } = require('node:path')
const command = app.commandLine
const key = 'disable-features'
const disabled = command.getSwitchValue(key).split(',')
const remaining = disabled.filter((v) => v && v !== 'ThirdPartyStoragePartitioning')
command.removeSwitch(key)
if (remaining.length) command.appendSwitch(key, remaining.join(','))
app.setAppPath(join(__dirname, '../..'))
require('../../dist/main.cjs')
