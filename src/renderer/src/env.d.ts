import type { DetailedHTMLProps, HTMLAttributes } from 'react'
import type { CooperApi } from '../../shared/types'

declare global {
  interface Window {
    cooper: CooperApi
  }
}

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      /** Extension action buttons, provided by electron-chrome-extensions. */
      'browser-action-list': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        alignment?: string
        partition?: string
      }
    }
  }
}
