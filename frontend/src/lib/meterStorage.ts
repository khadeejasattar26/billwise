// The last bill's meter reading, kept only in this browser so the meter check works on a later day
// without the server storing anything (decision 0015). Four values, no name, account or amounts.

import type { Baseline } from './plan'

const KEY = 'billwise-meter-baseline'
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Read lazily: touching localStorage throws in some private-browsing modes.
const browserStore = (): KeyValueStore => window.localStorage

function isBaseline(value: unknown): value is Baseline {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return Number.isInteger(v.reading) && (v.reading as number) >= 0
    && (v.date === null || (typeof v.date === 'string' && ISO_DATE.test(v.date)))
    && typeof v.month === 'string' && ISO_DATE.test(v.month)
    && Number.isInteger(v.mf) && (v.mf as number) > 0
}

/** The saved reading, or null if none is saved or what is saved is damaged. */
export function loadBaseline(store?: KeyValueStore): Baseline | null {
  try {
    const value: unknown = JSON.parse((store ?? browserStore()).getItem(KEY) ?? 'null')
    return isBaseline(value) ? value : null
  } catch {
    return null
  }
}

export function saveBaseline(baseline: Baseline, store?: KeyValueStore): void {
  // Copy the four fields by name, so nothing else can ride along into storage.
  const { reading, date, month, mf } = baseline
  try {
    ;(store ?? browserStore()).setItem(KEY, JSON.stringify({ reading, date, month, mf }))
  } catch {
    /* not remembered: the check still works while the page is open */
  }
}

export function clearBaseline(store?: KeyValueStore): void {
  try {
    ;(store ?? browserStore()).removeItem(KEY)
  } catch {
    /* nothing to clear */
  }
}
