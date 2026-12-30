import type { WebContents } from 'electron'
import { expect, it } from 'vitest'
import { editing, forgetDocument, objectToClose, setEditing } from './page-activity'

it('lets go of a sent draft, but not of a page that refused to close', () => {
  const wc = {} as WebContents
  setEditing(wc, true)
  setEditing(wc, false)
  expect(editing.has(wc)).toBe(false)
  objectToClose(wc)
  setEditing(wc, false)
  expect(editing.has(wc)).toBe(true)
  forgetDocument(wc)
  expect(editing.has(wc)).toBe(false)
})
