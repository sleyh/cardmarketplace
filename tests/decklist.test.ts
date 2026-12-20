import { describe, it, expect } from 'vitest'
import { normaliseImportRows, parseCsv, parseDeckList } from '../src/lib/decklist'

describe('deck list parser', () => {
  it('reads common formats and boards', () => {
    const d = parseDeckList(`Deck\n4 Lightning Bolt\n4 lightning bolt\n2x Counterspell (2X2) 50\n1 Sol Ring *F*\n\nSideboard\n3 Pyroblast\nSB: 1 Red Elemental Blast\n// comment`)
    expect(d).toEqual([
      { quantity: 8, name: 'Lightning Bolt', set: undefined, cn: undefined, foil: undefined, board: 'main' },
      { quantity: 2, name: 'Counterspell', set: '2x2', cn: '50', foil: undefined, board: 'main' },
      { quantity: 1, name: 'Sol Ring', set: undefined, cn: undefined, foil: true, board: 'main' },
      { quantity: 3, name: 'Pyroblast', set: undefined, cn: undefined, foil: undefined, board: 'side' },
      { quantity: 1, name: 'Red Elemental Blast', set: undefined, cn: undefined, foil: undefined, board: 'side' },
    ])
  })
})

describe('CSV import', () => {
  it('parses ManaBox-style CSV', () => {
    const rows = normaliseImportRows(parseCsv('Name,Set code,Collector number,Foil,Quantity,Condition,Language,Purchase price\n"Bilbo, Retired Burglar",ltr,196,foil,2,near_mint,English,1.50\n'))
    expect(rows).toEqual([{ name: 'Bilbo, Retired Burglar', set: 'ltr', cn: '196', quantity: 2, condition: 'NM', language: 'en', foil: true, price_cents: 150, scryfall_id: undefined }])
  })
  it('parses semicolon CSV with German decimal comma', () => {
    const rows = normaliseImportRows(parseCsv('Card;Set;Number;Qty;Condition;Price\nSol Ring;cmm;410;1;EX;"2,10"'))
    expect(rows[0]).toMatchObject({ name: 'Sol Ring', set: 'cmm', cn: '410', quantity: 1, condition: 'EX', price_cents: 210 })
  })
})

describe('Cardmarket stock export', () => {
  it('reads product ids, numeric languages and X flags from a semicolon export', () => {
    const csv = 'idArticle;idProduct;English Name;Exp. Name;Price;Language;Condition;Foil?;Signed?;Altered?;Comments;Amount\n' +
      '111;12345;Lightning Bolt;Magic 2010;1.20;3;EX;X;;;leichte Kratzer;4\n222;67890;;;0,50;1;NM;;X;;;1'
    const rows = normaliseImportRows(parseCsv(csv))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ name: 'Lightning Bolt', cm_id: 12345, language: 'de', condition: 'EX', foil: true, quantity: 4, price_cents: 120, comment: 'leichte Kratzer' })
    expect(rows[1]).toMatchObject({ name: '#67890', cm_id: 67890, language: 'en', foil: false, signed: true, price_cents: 50 })
  })
})
