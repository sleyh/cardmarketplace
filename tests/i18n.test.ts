import { describe, expect, it } from 'vitest'
import { translate } from '../src/lib/i18n'

describe('i18n', () => {
  it('translates to German, fills placeholders and falls back to English', () => {
    expect(translate('de', 'Add {n} cards to cart', { n: 3 })).toBe('3 Karten in den Warenkorb')
    expect(translate('en', 'Add {n} cards to cart', { n: 3 })).toBe('Add 3 cards to cart')
    expect(translate('de', 'Not translated yet')).toBe('Not translated yet')
  })
})
