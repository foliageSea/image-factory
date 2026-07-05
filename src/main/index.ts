import { app, shell, BrowserWindow, ipcMain, dialog, BrowserWindowConstructorOptions } from 'electron'
import { basename, extname, join } from 'path'
import { mkdir, writeFile } from 'fs/promises'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import sharp from 'sharp'
import icon from '../../resources/icon.png?asset'

type OutputFormat = 'png' | 'jpg' | 'webp' | 'ico' | 'icns'

type ConvertRequest = {
  files: string[]
  outputDirectory: string
  formats: OutputFormat[]
  outputSizes?: number[]
}

type ConvertResult = {
  source: string
  format: OutputFormat
  outputPath?: string
  outputPaths?: string[]
  ok: boolean
  error?: string
}

const defaultOutputSizes = [16, 24, 32, 48, 64, 128, 256]
const bitmapOutputSizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024]
const supportedOutputSizes = new Set(defaultOutputSizes)
const supportedBitmapOutputSizes = new Set(bitmapOutputSizes)
const supportedIcnsSizes = new Set([16, 32, 64, 128, 256, 512, 1024])
const icnsEntries = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024]
] as const

function fileStem(filePath: string): string {
  return basename(filePath, extname(filePath)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'image'
}

async function renderPng(inputPath: string, size?: number): Promise<Buffer> {
  const pipeline = sharp(inputPath).rotate()

  if (size) {
    pipeline.resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
  }

  return pipeline.png().toBuffer()
}

function buildIcns(entries: Array<{ type: string; data: Buffer }>): Buffer {
  const totalSize = 8 + entries.reduce((sum, entry) => sum + 8 + entry.data.length, 0)
  const chunks: Buffer[] = [Buffer.from('icns')]
  const size = Buffer.alloc(4)
  size.writeUInt32BE(totalSize, 0)
  chunks.push(size)

  for (const entry of entries) {
    const header = Buffer.alloc(8)
    header.write(entry.type, 0, 4, 'ascii')
    header.writeUInt32BE(entry.data.length + 8, 4)
    chunks.push(header, entry.data)
  }

  return Buffer.concat(chunks, totalSize)
}

function buildIco(entries: Array<{ size: number; data: Buffer }>): Buffer {
  const headerSize = 6
  const directorySize = entries.length * 16
  let offset = headerSize + directorySize
  const chunks: Buffer[] = []

  const header = Buffer.alloc(headerSize)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  chunks.push(header)

  for (const entry of entries) {
    const directory = Buffer.alloc(16)
    directory.writeUInt8(entry.size >= 256 ? 0 : entry.size, 0)
    directory.writeUInt8(entry.size >= 256 ? 0 : entry.size, 1)
    directory.writeUInt8(0, 2)
    directory.writeUInt8(0, 3)
    directory.writeUInt16LE(1, 4)
    directory.writeUInt16LE(32, 6)
    directory.writeUInt32LE(entry.data.length, 8)
    directory.writeUInt32LE(offset, 12)
    chunks.push(directory)
    offset += entry.data.length
  }

  chunks.push(...entries.map((entry) => entry.data))
  return Buffer.concat(chunks)
}

function normalizeOutputSizes(sizes: number[] | undefined, format: OutputFormat): number[] {
  const supportedSizes =
    format === 'ico' ? supportedOutputSizes : format === 'icns' ? supportedIcnsSizes : supportedBitmapOutputSizes
  const fallbackSizes = format === 'ico' ? defaultOutputSizes : format === 'icns' ? [256] : bitmapOutputSizes
  const normalized = [...new Set(sizes?.filter((size) => supportedSizes.has(size)) ?? fallbackSizes)]
  return normalized.length > 0 ? normalized.sort((a, b) => a - b) : fallbackSizes
}

async function convertOne(
  inputPath: string,
  outputDirectory: string,
  format: OutputFormat,
  request: ConvertRequest
): Promise<string[]> {
  const stem = fileStem(inputPath)
  const outputPath = join(outputDirectory, `${stem}.${format}`)
  const outputSizes = normalizeOutputSizes(request.outputSizes, format)

  if (format === 'ico') {
    const entries = await Promise.all(
      outputSizes.map(async (size) => ({ size, data: await renderPng(inputPath, size) }))
    )
    await writeFile(outputPath, buildIco(entries))
    return [outputPath]
  }

  if (format === 'icns') {
    const entries = await Promise.all(
      icnsEntries
        .filter(([, size]) => outputSizes.includes(size))
        .map(async ([type, size]) => ({ type, data: await renderPng(inputPath, size) }))
    )
    await writeFile(outputPath, buildIcns(entries))
    return [outputPath]
  }

  const extension = format === 'jpg' ? 'jpg' : format
  const outputPaths: string[] = []

  for (const size of outputSizes) {
    const sizedOutputPath = join(outputDirectory, `${stem}-${size}w.${extension}`)
    const pipeline = sharp(inputPath)
      .rotate()
      .resize(size, size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })

    if (format === 'png') await pipeline.png().toFile(sizedOutputPath)
    if (format === 'jpg') await pipeline.jpeg({ quality: 92 }).toFile(sizedOutputPath)
    if (format === 'webp') await pipeline.webp({ quality: 88 }).toFile(sizedOutputPath)
    outputPaths.push(sizedOutputPath)
  }

  return outputPaths
}

async function convertImages(request: ConvertRequest): Promise<ConvertResult[]> {
  await mkdir(request.outputDirectory, { recursive: true })
  const results: ConvertResult[] = []

  for (const source of request.files) {
    for (const format of request.formats) {
      try {
        const outputPaths = await convertOne(source, request.outputDirectory, format, request)
        results.push({ source, format, outputPath: outputPaths[0], outputPaths, ok: true })
      } catch (error) {
        results.push({
          source,
          format,
          ok: false,
          error: error instanceof Error ? error.message : 'Unknown conversion error'
        })
      }
    }
  }

  return results
}

function createWindow(): void {
  const windowOptions: BrowserWindowConstructorOptions = {
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 640,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  }

  // Create the browser window.
  const mainWindow = new BrowserWindow(windowOptions)

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.handle('images:select', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'tiff', 'svg'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })

    return result.canceled ? [] : result.filePaths
  })

  ipcMain.handle('directory:select', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('images:convert', async (_, request: ConvertRequest) => convertImages(request))

  ipcMain.handle('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.handle('window:toggleMaximize', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return false

    if (window.isMaximized()) {
      window.unmaximize()
      return false
    }

    window.maximize()
    return true
  })

  ipcMain.handle('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
