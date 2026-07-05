import { ElectronAPI } from '@electron-toolkit/preload'
import type { ImageFactoryApi } from './index'

declare global {
  interface Window {
    electron: ElectronAPI
    api: ImageFactoryApi
  }
}
