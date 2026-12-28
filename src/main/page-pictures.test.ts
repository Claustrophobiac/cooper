import { expect, it } from 'vitest'
import { PagePictures } from './page-pictures'

it('keeps a picture only while the page is at the same address', () => {
  const pictures = new PagePictures()
  pictures.set('a', 'https://a.test/', 'one')
  expect(pictures.get('a', 'https://a.test/')).toBe('one')
  expect(pictures.get('a', 'https://a.test/next')).toBeNull()
  pictures.clear()
  expect(pictures.get('a', 'https://a.test/')).toBeNull()
})

it('drops the picture that was taken longest ago', () => {
  const pictures = new PagePictures(2)
  pictures.set('a', 'a', '1')
  pictures.set('b', 'b', '2')
  pictures.set('a', 'a', '3')
  pictures.set('c', 'c', '4')
  expect(pictures.get('b', 'b')).toBeNull()
  expect(pictures.get('a', 'a')).toBe('3')
})
