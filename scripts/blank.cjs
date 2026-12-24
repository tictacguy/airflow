// An empty hidden window, used by logo-raster.mjs as a drawing board.
const { app, BrowserWindow } = require('electron')
app.dock?.hide()
app.whenReady().then(() => new BrowserWindow({ show: false }).loadURL('data:text/html,<p>'))
