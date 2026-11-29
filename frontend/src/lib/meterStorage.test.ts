import { describe, expect, it } from 'vitest'
import { clearBaseline, loadBaseline, saveBaseline } from './meterStorage'

function memoryStore() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

const baseline = { reading: 5100, date: '2026-10-22', month: '2026-10-01', mf: 1 }

describe('meter reading saved on the phone', () => {
  it('saves only the four meter values and reads them back', () => {
    const store = memoryStore()
    saveBaseline({ ...baseline, account_no: '0000000777' } as never, store)
    expect(JSON.parse([...store.data.values()][0])).toEqual(baseline)
    expect(loadBaseline(store)).toEqual(baseline)
  })
  it('can be deleted', () => {
    const store = memoryStore()
    saveBaseline(baseline, store)
    clearBaseline(store)
    expect(loadBaseline(store)).toBeNull()
  })
  it('ignores damaged or unexpected values instead of crashing', () => {
    for (const bad of ['not json', '{"reading":"5100"}', '{"reading":-1,"date":null,"month":"2026-10-01","mf":1}', '[]']) {
      const store = memoryStore()
      store.data.set('billwise-meter-baseline', bad)
      expect(loadBaseline(store)).toBeNull()
    }
  })
  it('keeps working when the browser blocks storage', () => {
    const blocked = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') }, removeItem: () => { throw new Error('denied') } }
    expect(loadBaseline(blocked)).toBeNull()
    expect(() => saveBaseline(baseline, blocked)).not.toThrow()
    expect(() => clearBaseline(blocked)).not.toThrow()
  })
})
