import { expect, it } from 'vitest'
import { pageAddress, redactCards, redactPage, redactUrl } from './redact'

it('hides sign-in secrets in addresses and leaves ordinary ones untouched', () => {
  expect(redactUrl('https://a.test/reset?token=abc&page=2')).toBe('https://a.test/reset?token=%5Bredacted%5D&page=2')
  expect(redactUrl('https://a.test/cb#access_token=abc&expires_in=1')).toBe('https://a.test/cb')
  expect(redactUrl('https://a.test/#/login?code=abc')).toBe('https://a.test/')
  expect(redactUrl('https://user:pass@a.test/x?page=2')).toBe('https://a.test/x?page=2')
  for (const url of ['https://a.test/?q=a%20b#section', 'https://a.test/#/inbox?page=2', 'mailto:a@b.test', 'nonsense']) {
    expect(redactUrl(url)).toBe(url)
  }
  expect(pageAddress('https://u:p@a.test/x?token=1#y')).toBe('https://a.test/x')
  expect(pageAddress('file:///etc/hosts')).toBe('')
})

it('hides card numbers but not other long numbers', () => {
  expect(redactCards('Card 4111 1111 1111 1111, exp 12/30')).toBe('Card [card number], exp 12/30')
  expect(redactCards('5555-5555-5555-4444')).toBe('[card number]')
  for (const text of ['Order 4111 1111 1111 1112', 'Call +44 20 7946 0958', '1700000000000']) expect(redactCards(text)).toBe(text)
})

it('cleans nested page results, changing links only when asked', () => {
  const page = { elements: [{ ref: 'e1', href: 'https://a.test/?token=x', value: '4111111111111111' }], width: 3, truncated: false }
  expect(redactPage(page, true)).toEqual({ elements: [{ ref: 'e1', href: 'https://a.test/?token=%5Bredacted%5D', value: '[card number]' }], width: 3, truncated: false })
  expect(redactPage(page, false).elements[0].href).toBe('https://a.test/?token=x')
})
