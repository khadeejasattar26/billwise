import { describe, expect, it } from 'vitest'
import { escapeText, foldLine, reminderIcs } from './ics'

const reminder = {
  date: '2026-11-06', title: 'BillWise: check your meter (5200 or less)',
  description: 'Your meter should show 5200 or less today.\nOpen BillWise; tap Check, then listen.',
  url: 'https://example.test/#/meter', uid: '2026-11-06-5100@billwise', stamp: new Date(Date.UTC(2026, 10, 29, 8, 5, 9)),
}

describe('reminder calendar file', () => {
  it('is one all-day event on the check date with a morning alarm and a link back to the meter screen', () => {
    const lines = reminderIcs(reminder).split('\r\n')
    expect(lines[0]).toBe('BEGIN:VCALENDAR')
    expect(lines).toContain('DTSTART;VALUE=DATE:20261106')
    expect(lines).toContain('DTEND;VALUE=DATE:20261107')
    expect(lines).toContain('DTSTAMP:20261129T080509Z')
    expect(lines).toContain('URL:https://example.test/#/meter')
    expect(lines).toContain('TRIGGER:PT10H')
    expect(lines.at(-2)).toBe('END:VCALENDAR')
  })
  it('escapes commas, semicolons, backslashes and line breaks in text', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne')
  })
  it('folds long lines at 75 bytes without splitting an Urdu letter', () => {
    const urdu = 'DESCRIPTION:' + 'میٹر دیکھیں، '.repeat(12)
    const folded = foldLine(urdu)
    const parts = folded.split('\r\n')
    expect(parts.length).toBeGreaterThan(1)
    for (const [i, part] of parts.entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75)
      if (i > 0) expect(part.startsWith(' ')).toBe(true)
    }
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(urdu)
  })
})
