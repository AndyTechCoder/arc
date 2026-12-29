// Match an explicit --disable-gpu launch before the browser reads its
// on-disk preference. Always use an isolated test Profile.
const { app } = require('electron')
const { join } = require('node:path')
app.commandLine.appendSwitch('disable-gpu')
app.setAppPath(join(__dirname, '../..'))
require('../../dist/main.cjs')
