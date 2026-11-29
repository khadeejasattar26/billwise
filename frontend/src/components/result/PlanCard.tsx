import { useState } from 'react'
import type { Lang, Strings } from '../../i18n'
import { formatDate } from '../../lib/format'
import { downloadText, reminderIcs } from '../../lib/ics'
import type { Plan } from '../../lib/plan'
import { meterNumber, planText } from '../../lib/planText'
import { CalendarIcon, MeterIcon } from '../ui/icons'
import { button, card } from '../ui/styles'
import { ListenButton } from './PlainWords'

type Props = { plan: Plan; today: string; sample: boolean; lang: Lang; t: Strings; onCheckMeter: () => void }

/**
 * Next month's target, from the bill alone: one meter number to look at halfway through the month,
 * a calendar reminder for that day, and the meter check. It warns before the next bill, not after.
 */
export function PlanCard({ plan, today, sample, lang, t, onCheckMeter }: Props) {
  const [reminderSaved, setReminderSaved] = useState(false)
  const text = planText(plan, today, lang, t)
  const spoken = [t.planTitle, text.status, text.lastYear, text.target, text.cap, text.perDay].filter(Boolean).join(' ')
  const canRemind = !sample && text.target !== null

  function saveReminder() {
    const date = plan.checkDate as string
    const url = `${window.location.origin}${window.location.pathname}#/meter`
    const reading = meterNumber(plan.checkReading)
    downloadText('billwise-meter-reminder.ics', reminderIcs({
      date, url, stamp: new Date(), uid: `${date}-${plan.checkReading}@billwise`,
      title: t.reminderTitle(reading), description: t.reminderText(reading, url),
    }), 'text/calendar')
    setReminderSaved(true)
  }

  const action = 'min-h-14 w-full px-4 py-1.5 text-lg'
  return (
    <section aria-labelledby="plan-h" className={card}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="plan-h" className="text-xl text-ink ltr:font-bold">{t.planTitle}</h2>
        <ListenButton key={lang + spoken} text={spoken} lang={lang} t={t} onDark={false} />
      </div>
      <div className="space-y-2">
        <p>{text.status}</p>
        {text.lastYear && <p>{text.lastYear}</p>}
        <div className="rounded-2xl bg-brand-50 p-3 text-brand-900 ring-1 ring-brand-900/10">
          {text.target && <p className="text-xl font-semibold">{text.target}</p>}
          <p className={text.target ? '' : 'text-xl font-semibold'}>{text.cap}</p>
          <p>{text.perDay}</p>
        </div>
        <p className="text-sm text-slate-600">{t.planEstimate}</p>
      </div>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {canRemind && (
          <button type="button" onClick={saveReminder} className={`${button.secondary} ${action}`}>
            <CalendarIcon className="size-5 shrink-0" /> {t.planRemind(formatDate(plan.checkDate as string, lang, true, true))}
          </button>
        )}
        <button type="button" onClick={onCheckMeter} className={`${button.secondary} ${action}`}>
          <MeterIcon className="size-5 shrink-0" /> {t.planCheckNow}
        </button>
      </div>
      {reminderSaved && <p role="status" className="mt-2 text-base text-slate-700">{t.planReminderSaved}</p>}
      {sample && <p className="mt-2 text-sm text-slate-600">{t.planSampleNote}</p>}
    </section>
  )
}
