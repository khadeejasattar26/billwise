import { describe, expect, it } from 'vitest'
import type { BillFields } from '../api'
import { SAMPLE_RESULT } from '../data/sampleBill'
import {
  addDays, addMonths, baselineFromFields, daysBetween, meterCheck, monthsUnderLimit, nextMonthPlan,
  parseReading, protectedStatus, todayIso, type Baseline,
} from './plan'

const sample = SAMPLE_RESULT.fields

/** A bill for a given month whose history holds `units` for the months before it, newest last. */
function bill(month: string, units: number, history: number[], extra: Partial<BillFields> = {}): BillFields {
  return {
    ...sample, category: null, billing_month: month, units, multiplying_factor: 1,
    history: history.map((u, i) => ({ month: addMonths(month, i - history.length), units: u, bill: 0, payment: 0 })),
    ...extra,
  }
}

describe('dates', () => {
  it('adds days and months across month and year ends', () => {
    expect(addDays('2026-10-22', 15)).toBe('2026-11-06')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonths('2026-10-01', -11)).toBe('2025-11-01')
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01')
    expect(daysBetween('2026-10-22', '2026-11-06')).toBe(15)
  })
  it("uses the visitor's own calendar date for today", () => {
    expect(todayIso(new Date(2026, 10, 6, 23, 30))).toBe('2026-11-06')
  })
})

describe('protected status', () => {
  it('counts the months in a row at or under 200, including this bill', () => {
    expect(monthsUnderLimit(sample)).toBe(3) // Oct 100, Sep 180, Aug 90, then Jul 240
  })
  it('trusts a printed UNPROTECTED and shows how many months are left', () => {
    expect(protectedStatus(sample)).toEqual({ kind: 'regaining', done: 3, left: 3 })
  })
  it('says the lower rate is due once six months are done, even if the bill still says unprotected', () => {
    const f = bill('2026-10-01', 150, [300, 120, 110, 100, 90, 80], { category: 'UNPROTECTED' })
    expect(protectedStatus(f)).toEqual({ kind: 'regaining', done: 6, left: 0 })
  })
  it('works without a printed category: six months under 200 is protected, a recent month over is not', () => {
    expect(protectedStatus(bill('2026-10-01', 150, [190, 120, 110, 100, 90]))).toEqual({ kind: 'protected' })
    expect(protectedStatus(bill('2026-10-01', 150, [250, 120]))).toEqual({ kind: 'regaining', done: 2, left: 4 })
  })
  it('says unknown when there is too little history to tell', () => {
    expect(protectedStatus(bill('2026-10-01', 150, [120, 110]))).toEqual({ kind: 'unknown' })
  })
  it('a gap in the printed history ends the run instead of being counted', () => {
    const f = bill('2026-10-01', 150, [100, 100])
    f.history.splice(0, 1) // no row for August
    expect(monthsUnderLimit(f)).toBe(2)
  })
})

describe('next month plan', () => {
  it('turns the sample bill into a meter number to check halfway through the next cycle', () => {
    expect(nextMonthPlan(sample)).toEqual({
      status: { kind: 'regaining', done: 3, left: 3 },
      perDay: 6,
      lastYear: { month: '2025-11-01', units: 110 },
      checkDate: '2026-11-06',
      checkReading: 5200,
      capReading: 5300,
      nextReadingDate: '2026-11-21',
    })
  })
  it('divides by the multiplying factor: an MF 5 meter moves 40 on the dial for 200 units', () => {
    const plan = nextMonthPlan({ ...sample, multiplying_factor: 5 })
    expect(plan?.capReading).toBe(5100 + 40)
  })
  it('still gives the meter limit without a reading date, but no day to check', () => {
    const plan = nextMonthPlan({ ...sample, reading_date: null })
    expect(plan?.checkDate).toBeNull()
    expect(plan?.capReading).toBe(5300)
  })
  it('is shown in summer when last year next month was low enough to aim for', () => {
    const f = bill('2026-07-01', 450, [300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300])
    f.history[1] = { ...f.history[1], units: 180 } // August 2025 (history starts at July 2025)
    expect(nextMonthPlan(f)?.lastYear).toEqual({ month: '2025-08-01', units: 180 })
  })
  it('is not shown when both this month and last year are far above 200', () => {
    expect(nextMonthPlan(bill('2026-07-01', 450, Array(12).fill(420)))).toBeNull()
  })
  it('needs the meter reading printed on the bill', () => {
    expect(nextMonthPlan({ ...sample, current_reading: null })).toBeNull()
    expect(baselineFromFields({ ...sample, current_reading: null })).toBeNull()
  })
})

describe('meter check', () => {
  const base: Baseline = { reading: 5100, date: '2026-10-22', month: '2026-10-01', mf: 1 }

  it('140 units in 15 days is on pace for 280, so it warns about the day 200 is passed', () => {
    expect(meterCheck(base, 5240, '2026-11-06')).toEqual({
      kind: 'result', used: 140, left: 60, status: 'risk', daysLeft: 15, perDayLeft: 4,
      projected: 280, crossDate: '2026-11-13', acHourSaves: 23,
    })
  })
  it('90 units in 15 days stays under 200', () => {
    const check = meterCheck(base, 5190, '2026-11-06')
    expect(check).toMatchObject({ kind: 'result', status: 'ok', projected: 180, crossDate: null, acHourSaves: null })
  })
  it('over 200 already says so, with nothing left to spend', () => {
    expect(meterCheck(base, 5320, '2026-11-15')).toMatchObject({ status: 'over', left: -20, perDayLeft: null })
  })
  it('a number below the bill reading is a misread, not negative units', () => {
    expect(meterCheck(base, 5000, '2026-11-06')).toEqual({ kind: 'lower' })
  })
  it('more than 1,000 units since the bill is treated as a misread', () => {
    expect(meterCheck(base, 9100, '2026-11-06')).toEqual({ kind: 'implausible', used: 4000 })
  })
  it('a check more than 40 days after the reading asks for the new bill', () => {
    expect(meterCheck(base, 5300, '2026-12-05')).toEqual({ kind: 'stale', days: 44 })
  })
  it('without a reading date it gives units used and left, but no pace', () => {
    expect(meterCheck({ ...base, date: null }, 5240, '2026-11-06')).toMatchObject({
      used: 140, left: 60, status: 'ok', daysLeft: null, projected: null,
    })
  })
  it('on the reading day itself there is no pace yet, and a wrong clock never gives negative days', () => {
    expect(meterCheck(base, 5110, '2026-10-22')).toMatchObject({ status: 'ok', projected: null, daysLeft: 30 })
    expect(meterCheck(base, 5110, '2026-10-01')).toMatchObject({ status: 'ok', daysLeft: 30 })
  })
  it('multiplies by the meter factor', () => {
    expect(meterCheck({ ...base, mf: 5 }, 5130, '2026-11-06')).toMatchObject({ used: 150 })
  })
})

describe('typed readings', () => {
  it('accepts digits with spaces or commas, in English or Urdu digits', () => {
    expect(parseReading('15940')).toBe(15940)
    expect(parseReading(' 15,940 ')).toBe(15940)
    expect(parseReading('۱۵۹۴۰')).toBe(15940)
    expect(parseReading('١٥٩٤٠')).toBe(15940)
  })
  it('refuses decimals, letters, empty input and more than 7 digits', () => {
    for (const text of ['15940.5', '15a40', '', '12345678', '-5']) expect(parseReading(text)).toBeNull()
  })
})
