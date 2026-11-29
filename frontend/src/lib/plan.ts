// Next month's plan and the mid-month meter check (decision 0015).
//
// Everything here runs in the browser, from the bill the browser already holds, so a reading the
// visitor types in never leaves the phone. Pure functions: dates come in as ISO strings ("2026-10-22")
// and "today" is a parameter, which keeps every rule testable.

import type { BillFields } from '../api'
import { AC_KW, PROTECTED_LIMIT } from './constants'

/** Months in a row at or under the limit that earn the lower "protected" rate (NEPRA, 2021). */
export const PROTECTED_MONTHS = 6
/** Pakistani meters are read about once a month, so a plan covers a 30-day reading cycle. */
export const CYCLE_DAYS = 30
/** Above this many units, staying under 200 next month is out of reach, so no plan is shown. */
export const PLAN_MAX_UNITS = 300
/** A meter check this long after the bill's reading belongs to the next bill. */
export const STALE_AFTER_DAYS = 40
/** More units than this since the bill almost always means a misread number or the wrong meter. */
export const IMPLAUSIBLE_UNITS = 1000

/** Where this month started: the meter reading printed on the latest bill. */
export type Baseline = {
  reading: number
  /** When that reading was taken; null when the bill's reading date could not be read. */
  date: string | null
  /** The bill's month, e.g. "2026-10-01". */
  month: string
  /** Meter multiplying factor: units = reading difference × mf. */
  mf: number
}

export type PlanStatus =
  | { kind: 'protected' }
  | { kind: 'regaining'; done: number; left: number }
  | { kind: 'unknown' }

export type Plan = {
  status: PlanStatus
  /** Whole units a day that keep a 30-day cycle at or under 200. */
  perDay: number
  /** The coming month one year ago, from the bill's printed history. */
  lastYear: { month: string; units: number } | null
  /** Halfway through the next cycle: the day to look at the meter. */
  checkDate: string | null
  /** The highest meter reading on checkDate that is still on track. */
  checkReading: number
  /** The meter must not go past this before the next reading. */
  capReading: number
  nextReadingDate: string | null
}

export type MeterCheck =
  | { kind: 'lower' }
  | { kind: 'implausible'; used: number }
  | { kind: 'stale'; days: number }
  | {
      kind: 'result'
      used: number
      /** Units left before 200; negative once over. */
      left: number
      status: 'ok' | 'risk' | 'over'
      daysLeft: number | null
      /** Units a day that still keep the month under 200, rounded down to one decimal. */
      perDayLeft: number | null
      /** Units for the whole cycle at the pace so far. */
      projected: number | null
      /** The day the pace so far passes 200. */
      crossDate: string | null
      /** Units saved by running a 1.5-ton AC one hour less each remaining day. */
      acHourSaves: number | null
    }

// ---- dates as ISO strings, computed in UTC so time zones and clock changes can't shift a day ----

const DAY_MS = 86_400_000

function utc(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}

export function addDays(iso: string, days: number): string {
  return new Date(utc(iso) + days * DAY_MS).toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS)
}

/** First day of the month `months` away: addMonths("2026-10-01", -11) is "2025-11-01". */
export function addMonths(iso: string, months: number): string {
  const [year, month] = iso.split('-').map(Number)
  const index = year * 12 + month - 1 + months
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`
}

/** The visitor's own calendar date. */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

// ---- the bill's side: status and next month's plan ----

export function baselineFromFields(fields: BillFields): Baseline | null {
  if (fields.current_reading == null || !fields.billing_month) return null
  const mf = fields.multiplying_factor && fields.multiplying_factor > 0 ? fields.multiplying_factor : 1
  return { reading: fields.current_reading, date: fields.reading_date ?? null, month: fields.billing_month, mf }
}

function unitsByMonth(fields: BillFields): Map<string, number> {
  const units = new Map<string, number>()
  for (const row of fields.history) if (row.units != null) units.set(row.month, row.units)
  if (fields.billing_month && fields.units != null) units.set(fields.billing_month, fields.units)
  return units
}

/** Months in a row at or under 200, ending with this bill's month. A month missing from the history ends the run. */
export function monthsUnderLimit(fields: BillFields): number {
  if (!fields.billing_month) return 0
  const units = unitsByMonth(fields)
  let count = 0
  for (let month = fields.billing_month; ; month = addMonths(month, -1)) {
    const used = units.get(month)
    if (used == null || used > PROTECTED_LIMIT) return count
    count++
  }
}

/**
 * Protected or not. The printed category wins; without one, the history decides: six months at or
 * under 200 is protected, any month over 200 in the last six is not, and too little history is unknown.
 */
export function protectedStatus(fields: BillFields): PlanStatus {
  const done = monthsUnderLimit(fields)
  const category = (fields.category ?? '').toLowerCase().replace(/-/g, ' ')
  const printedUnprotected = category.includes('unprotected') || category.includes('non protected')
  const printedProtected = !printedUnprotected && category.includes('protected')
  if (printedProtected) return { kind: 'protected' }
  if (!printedUnprotected) {
    if (done >= PROTECTED_MONTHS) return { kind: 'protected' }
    const month = fields.billing_month
    if (!month) return { kind: 'unknown' }
    const units = unitsByMonth(fields)
    const recent = Array.from({ length: PROTECTED_MONTHS }, (_, i) => units.get(addMonths(month, -i)))
    if (!recent.some((u) => u != null && u > PROTECTED_LIMIT)) return { kind: 'unknown' }
  }
  return { kind: 'regaining', done: Math.min(done, PROTECTED_MONTHS), left: Math.max(0, PROTECTED_MONTHS - done) }
}

/** Next month's target, or null when the bill lacks a meter reading or 200 units is out of reach. */
export function nextMonthPlan(fields: BillFields): Plan | null {
  const base = baselineFromFields(fields)
  if (!base || fields.units == null) return null
  const lastYearMonth = addMonths(base.month, -11)
  const row = fields.history.find((r) => r.month === lastYearMonth && r.units != null)
  const lastYear = row ? { month: row.month, units: row.units as number } : null
  if (Math.min(fields.units, lastYear?.units ?? Infinity) > PLAN_MAX_UNITS) return null
  return {
    status: protectedStatus(fields),
    perDay: Math.floor(PROTECTED_LIMIT / CYCLE_DAYS),
    lastYear,
    checkDate: base.date ? addDays(base.date, CYCLE_DAYS / 2) : null,
    checkReading: base.reading + Math.floor(PROTECTED_LIMIT / 2 / base.mf),
    capReading: base.reading + Math.floor(PROTECTED_LIMIT / base.mf),
    nextReadingDate: base.date ? addDays(base.date, CYCLE_DAYS) : null,
  }
}

// ---- the meter's side: units so far against the bill's reading ----

export function meterCheck(base: Baseline, reading: number, today: string): MeterCheck {
  const used = (reading - base.reading) * base.mf
  if (used < 0) return { kind: 'lower' }
  if (used > IMPLAUSIBLE_UNITS) return { kind: 'implausible', used }
  // A clock set before the reading date counts as day 0, not as negative days.
  const daysSince = base.date ? Math.max(0, daysBetween(base.date, today)) : null
  if (daysSince != null && daysSince > STALE_AFTER_DAYS) return { kind: 'stale', days: daysSince }

  const left = PROTECTED_LIMIT - used
  const daysLeft = daysSince == null ? null : Math.max(0, CYCLE_DAYS - daysSince)
  const pace = daysSince ? used / daysSince : null // no pace on the reading day itself
  const projected = pace == null ? null : Math.round(pace * CYCLE_DAYS)
  const status = used > PROTECTED_LIMIT ? 'over' : projected != null && projected > PROTECTED_LIMIT ? 'risk' : 'ok'
  return {
    kind: 'result',
    used,
    left,
    status,
    daysLeft,
    perDayLeft: left > 0 && daysLeft ? Math.floor((left / daysLeft) * 10) / 10 : null,
    projected,
    crossDate: status === 'risk' && pace && base.date ? addDays(base.date, Math.floor(PROTECTED_LIMIT / pace) + 1) : null,
    acHourSaves: status === 'risk' && daysLeft ? Math.round(AC_KW * daysLeft) : null,
  }
}

/**
 * A typed meter reading: digits only (spaces and commas allowed), at most 7 digits. Urdu (۰-۹) and
 * Arabic (٠-٩) digits count too, since an Urdu phone keyboard may type them.
 */
export function parseReading(text: string): number | null {
  const digits = text
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s,٬]/g, '')
  return /^\d{1,7}$/.test(digits) ? Number(digits) : null
}
