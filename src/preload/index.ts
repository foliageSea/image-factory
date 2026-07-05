import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {
  selectImages: (): Promise<string[]> => ipcRenderer.invoke('images:select'),
  selectOutputDirectory: (): Promise<string | null> => ipcRenderer.invoke('directory:select'),
  convertImages: (request: ConvertRequest): Promise<ConvertResult[]> =>
    ipcRenderer.invoke('images:convert', request),
  minimizeWindow: (): Promise<void> => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: (): Promise<boolean> => ipcRenderer.invoke('window:toggleMaximize'),
  closeWindow: (): Promise<void> => ipcRenderer.invoke('window:close')
}

export type OutputFormat = 'png' | 'jpg' | 'webp' | 'ico' | 'icns'

export type ConvertRequest = {
  files: string[]
  outputDirectory: string
  formats: OutputFormat[]
  outputSizes?: number[]
}

export type ConvertResult = {
  source: string
  format: OutputFormat
  outputPath?: string
  outputPaths?: string[]
  ok: boolean
  error?: string
}

export type ImageFactoryApi = typeof api

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
