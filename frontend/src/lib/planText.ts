// The sentences for next month's plan and the meter check, built in one place so the text on screen
// and the text read aloud by the Listen button are always the same (decision 0015).

import type { Lang, Strings } from '../i18n'
import { PROTECTED_LIMIT } from './constants'
import { formatDate, formatNumber } from './format'
import type { Baseline, MeterCheck, Plan, PlanStatus } from './plan'

/** Meter readings appear as the meter shows them: digits only, no thousands separator. */
export const meterNumber = (n: number) => String(n)

function statusSentence(status: PlanStatus, t: Strings): string {
  if (status.kind === 'protected') return t.planProtected
  if (status.kind === 'unknown') return t.planUnknown
  if (status.left === 0) return t.planRegainingDone
  if (status.done === 0) return t.planRegainingStart
  return t.planRegaining(status.done, status.left)
}

export type PlanText = { status: string; lastYear: string | null; target: string | null; cap: string; perDay: string }

/** The card's sentences, shared by the page and the Listen button. */
export function planText(plan: Plan, today: string, lang: Lang, t: Strings): PlanText {
  const date = (iso: string) => formatDate(iso, lang)
  const { lastYear } = plan
  const checkAhead = plan.checkDate !== null && plan.checkDate >= today
  return {
    status: statusSentence(plan.status, t),
    lastYear: lastYear
      ? [t.planLastYear(formatDate(lastYear.month, lang, false), formatNumber(lastYear.units)),
         lastYear.units > PROTECTED_LIMIT ? t.planLastYearOver : ''].join(' ').trim()
      : null,
    // Once the halfway day has passed there is nothing to wait for: the meter check is the next step.
    target: checkAhead ? t.planCheck(date(plan.checkDate as string), meterNumber(plan.checkReading)) : null,
    cap: plan.nextReadingDate
      ? t.planCap(date(plan.nextReadingDate), meterNumber(plan.capReading))
      : t.planCapNoDate(meterNumber(plan.capReading)),
    perDay: t.planPerDay(formatNumber(plan.perDay)),
  }
}

/** The result as sentences, shared by the page and the Listen button. */
export function meterSentences(check: MeterCheck, baseline: Baseline, lang: Lang, t: Strings): string[] {
  if (check.kind === 'lower') return [t.meterLower(meterNumber(baseline.reading))]
  if (check.kind === 'implausible') return [t.meterImplausible(formatNumber(check.used))]
  if (check.kind === 'stale') return [t.meterStale]
  const lines = [t.meterUsed(formatNumber(check.used))]
  if (check.status === 'over') return [...lines, t.meterOver]
  lines.push(t.meterLeft(formatNumber(check.left)))
  if (check.perDayLeft !== null && check.daysLeft) {
    const perDay = formatNumber(check.perDayLeft, Number.isInteger(check.perDayLeft) ? 0 : 1)
    lines.push(t.meterPerDay(perDay, check.daysLeft))
  }
  if (check.status === 'risk' && check.crossDate) lines.push(t.meterRisk(formatDate(check.crossDate, lang)))
  if (check.acHourSaves) lines.push(t.meterAcTip(formatNumber(check.acHourSaves)))
  if (check.status === 'ok' && check.projected !== null) lines.push(t.meterOk(formatNumber(check.projected)))
  return lines
}
