import { useEffect, useRef, useState, type FormEvent } from 'react'
import { readMeter } from '../api'
import { FlowLayout } from '../components/layout/FlowLayout'
import { ListenButton } from '../components/result/PlainWords'
import { AlertIcon, CameraIcon, CheckIcon, ShieldIcon } from '../components/ui/icons'
import { button, card, focusRing } from '../components/ui/styles'
import type { Lang, Strings } from '../i18n'
import { formatDate } from '../lib/format'
import { loadImage, prepareForUpload } from '../lib/photo'
import { meterCheck, parseReading, type Baseline, type MeterCheck } from '../lib/plan'
import { meterNumber, meterSentences } from '../lib/planText'

const ACCEPT = '.jpg,.jpeg,.png,image/jpeg,image/png'

type Props = {
  t: Strings
  lang: Lang
  /** Where this month started; null when no bill has been read on this phone. */
  baseline: Baseline | null
  today: string
  sample: boolean
  /** The baseline is the one saved on this phone, so say so and offer to delete it. */
  savedOnPhone: boolean
  /** Agreement already given on the consent screen this visit (it covers sending photos to OpenAI). */
  consent: boolean
  onBack: () => void
  onUploadBill: () => void
  onForget: () => void
}

/**
 * Units used since the last bill, from a typed reading (stays on the phone) or a photo (read on the
 * server, only after the visitor agrees). One question, one answer, and it can be heard.
 */
export function MeterScreen({ t, lang, baseline, today, sample, savedOnPhone, consent, onBack, onUploadBill, onForget }: Props) {
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [check, setCheck] = useState<MeterCheck | null>(null)
  const [photo, setPhoto] = useState<'idle' | 'reading' | 'read' | 'failed'>('idle')
  const [agreed, setAgreed] = useState(false)
  const [forgotten, setForgotten] = useState(false)
  const camera = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  const forgottenNote = forgotten && <p role="status" className="text-base text-slate-700">{t.meterForgotten}</p>
  const uploadButton = (
    <button type="button" onClick={onUploadBill} className={`${button.primary} min-h-14 w-full px-4 text-lg`}>
      <CameraIcon className="size-5 shrink-0" /> {t.meterUploadBill}
    </button>
  )

  if (!baseline) {
    return (
      <FlowLayout t={t} title={t.meterTitle} onBack={onBack}>
        {forgottenNote}
        <p>{t.meterNoBill}</p>
        {uploadButton}
      </FlowLayout>
    )
  }
  const base = baseline

  function submit(e: FormEvent) {
    e.preventDefault()
    const reading = parseReading(text)
    setInvalid(reading === null)
    setCheck(reading === null ? null : meterCheck(base, reading, today))
  }

  function openCamera() {
    setAgreed(true) // the button that opens the camera is labelled "I agree" until agreement is given
    camera.current?.click()
  }

  async function readPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // the same photo can be chosen again
    if (!file) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setPhoto('reading')
    setCheck(null)
    try {
      const upload = await prepareForUpload(await loadImage(file), file).catch(() => file)
      const reading = await readMeter(upload, controller.signal)
      if (controller.signal.aborted) return
      setText(String(reading))
      setInvalid(false)
      setPhoto('read')
    } catch {
      if (!controller.signal.aborted) setPhoto('failed')
    }
  }

  const sentences = check ? meterSentences(check, base, lang, t) : []
  const warn = check !== null && (check.kind !== 'result' || check.status !== 'ok')
  const mayUsePhotos = consent || agreed

  return (
    <FlowLayout t={t} title={t.meterTitle} onBack={onBack}>
      {sample && <p className="rounded-xl border border-brand-900/10 bg-brand-50 px-3 py-2 text-base text-brand-900">{t.meterSample(formatDate(today, lang))}</p>}
      <p className="text-lg">
        {base.date ? t.meterBaseline(meterNumber(base.reading), formatDate(base.date, lang)) : t.meterBaselineNoDate(meterNumber(base.reading))}
      </p>

      <form onSubmit={submit} noValidate className={`${card} space-y-3`}>
        <label htmlFor="meter-reading" className="block text-xl text-ink ltr:font-bold">{t.meterLabel}</label>
        <input id="meter-reading" value={text} onChange={(e) => { setText(e.target.value); setPhoto('idle') }}
               inputMode="numeric" autoComplete="off" dir="ltr" maxLength={12}
               aria-invalid={invalid} aria-describedby={invalid ? 'meter-hint meter-error' : 'meter-hint'}
               className={`min-h-14 w-full rounded-lg border border-brand-200 bg-white px-4 text-2xl tracking-widest text-ink ${focusRing}`} />
        <p id="meter-hint" className="text-base text-slate-600">{t.meterHint}</p>
        {invalid && <p id="meter-error" role="alert" className="text-base font-semibold text-red-700">{t.meterInvalid}</p>}
        {photo === 'read' && <p role="status" className="text-base text-brand-900">{t.meterPhotoRead(text)}</p>}
        <button type="submit" className={`${button.primary} min-h-14 w-full px-4 text-lg`}>{t.meterSubmit}</button>
      </form>

      {check && (
        <section aria-labelledby="meter-result-h" aria-live="polite"
                 className={`${card} ${warn ? 'bg-amber-50 ring-1 ring-amber-200' : ''}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 id="meter-result-h" className="text-xl text-ink ltr:font-bold">{t.meterResultTitle}</h2>
            <ListenButton key={lang + sentences.join(' ')} text={sentences.join(' ')} lang={lang} t={t} onDark={false} />
          </div>
          <ul className="space-y-2">
            {sentences.map((line) => (
              <li key={line} className="flex gap-3 text-lg">
                {warn ? <AlertIcon className="mt-1 size-6 shrink-0 text-amber-700" /> : <CheckIcon className="mt-1 size-6 shrink-0 text-brand-700" />}
                <span>{line}</span>
              </li>
            ))}
          </ul>
          {check.kind === 'stale' && <div className="mt-4">{uploadButton}</div>}
        </section>
      )}

      <section className={`${card} space-y-3`} aria-label={t.meterPhoto}>
        <p className="text-center text-base text-slate-600">{t.meterOr}</p>
        <p className="text-base text-slate-700">{t.meterPhotoTip}</p>
        <p className="flex gap-2 text-base text-slate-700"><ShieldIcon className="mt-0.5 size-5 shrink-0 text-brand-700" />{t.meterPhotoNotice}</p>
        <button type="button" onClick={openCamera} disabled={photo === 'reading'} className={`${button.secondary} min-h-14 w-full px-4 text-lg`}>
          <CameraIcon className="size-5 shrink-0" /> {photo === 'reading' ? t.meterReadingPhoto : mayUsePhotos ? t.meterPhoto : t.meterPhotoAgree}
        </button>
        {photo === 'failed' && <p role="alert" className="text-base font-semibold text-red-700">{t.meterPhotoFailed}</p>}
        <input ref={camera} type="file" accept={ACCEPT} capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={readPhoto} />
      </section>

      {savedOnPhone && !forgotten && (
        <div className="space-y-2 text-base text-slate-600">
          <p>{t.meterSavedNote}</p>
          <button type="button" onClick={() => { setForgotten(true); onForget() }}
                  className={`min-h-12 rounded-md px-1 text-brand-800 underline underline-offset-4 ${focusRing}`}>
            {t.meterForget}
          </button>
        </div>
      )}
      {forgottenNote}
    </FlowLayout>
  )
}
