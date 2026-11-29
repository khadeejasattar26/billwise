// A one-event calendar file (RFC 5545). The phone's own calendar does the reminding, so the meter
// reminder needs no server, account or phone number (decision 0015).

import { addDays } from './plan'

export type Reminder = {
  /** All-day event on this date, e.g. "2026-11-06". */
  date: string
  title: string
  description: string
  /** Opens BillWise on the meter screen. */
  url: string
  /** Same uid for the same reminder, so downloading it twice updates one event. */
  uid: string
  /** When the file was made (DTSTAMP). */
  stamp: Date
}

/** The alarm fires at 10:00 on the day: early enough to act, late enough not to wake anyone. */
const ALARM_AFTER_MIDNIGHT = 'PT10H'

export function reminderIcs(r: Reminder): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BillWise//Meter reminder//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${r.uid}`,
    `DTSTAMP:${r.stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
    `DTSTART;VALUE=DATE:${compact(r.date)}`,
    `DTEND;VALUE=DATE:${compact(addDays(r.date, 1))}`,
    `SUMMARY:${escapeText(r.title)}`,
    `DESCRIPTION:${escapeText(r.description)}`,
    `URL:${r.url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(r.title)}`,
    `TRIGGER:${ALARM_AFTER_MIDNIGHT}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines.map(foldLine).join('\r\n') + '\r\n'
}

function compact(iso: string): string {
  return iso.replace(/-/g, '')
}

/** Backslash, semicolon, comma and line breaks must be escaped inside text values. */
export function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/**
 * Lines longer than 75 bytes continue on the next line, which starts with a space. Counted in UTF-8
 * bytes, because an Urdu letter takes 2, and never splitting a character in half.
 */
export function foldLine(line: string): string {
  const encoder = new TextEncoder()
  const parts: string[] = []
  let current = ''
  let bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    const limit = parts.length === 0 ? 75 : 74 // continuation lines spend one byte on the leading space
    if (bytes + size > limit) {
      parts.push(current)
      current = ''
      bytes = 0
    }
    current += char
    bytes += size
  }
  parts.push(current)
  return parts.join('\r\n ')
}

/** Hand a text file to the browser to save or open. */
export function downloadText(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // Revoke later: some phones read the file after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
