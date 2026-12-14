/// <reference types="vite/client" />
import type { CooperApi } from '../../shared/types'

declare global {
  interface Window {
    cooper: CooperApi
  }
}
