import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_RESULT, SAMPLE_TODAY } from '../data/sampleBill'
import { STRINGS } from '../i18n'
import { AnswerScreen } from './AnswerScreen'
import { AskScreen } from './AskScreen'
import { CheckScreen } from './CheckScreen'
import { ConsentScreen } from './ConsentScreen'
import { DetailsScreen } from './DetailsScreen'
import { MeterScreen } from './MeterScreen'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const ur = STRINGS.ur
const en = STRINGS.en
const noop = () => {}

describe('ConsentScreen', () => {
  it('asks one question with one big answer, as step 1 of 3', () => {
    const onAgree = vi.fn()
    render(<ConsentScreen t={ur} onBack={noop} onAgree={onAgree} />)
    expect(screen.getByText(ur.stepOf(1, 3))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: ur.consentYes }))
    expect(onAgree).toHaveBeenCalledOnce()
  })
})

describe('CheckScreen', () => {
  const photo = { url: 'blob:x', unreadable: false }
  it('makes "retake" the main action when the photo looks blurry, but still allows using it', () => {
    const onUse = vi.fn()
    render(<CheckScreen t={en} photo={{ ...photo, issues: ['blurry'] }} onBack={noop} onRetake={noop} onUse={onUse} />)
    const buttons = screen.getAllByRole('button').map((b) => b.textContent)
    expect(buttons.slice(-2)).toEqual([en.retake, en.usePhotoAnyway])
    expect(screen.getByText(en.checkIssues.blurry)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.usePhotoAnyway }))
    expect(onUse).toHaveBeenCalledOnce()
  })
  it('makes "use this photo" the main action when the photo is clear', () => {
    render(<CheckScreen t={en} photo={{ ...photo, issues: [] }} onBack={noop} onRetake={noop} onUse={noop} />)
    expect(screen.getAllByRole('button').map((b) => b.textContent).slice(-2)).toEqual([en.usePhoto, en.retake])
  })
  it('offers only a retake when the photo cannot be opened', () => {
    render(<CheckScreen t={en} photo={{ url: 'blob:x', issues: null, unreadable: true }} onBack={noop} onRetake={noop} onUse={noop} />)
    expect(screen.queryByRole('button', { name: en.usePhotoAnyway })).toBeNull()
    expect(screen.getByText(en.checkUnreadable)).toBeTruthy()
  })
})

describe('AnswerScreen', () => {
  it('leads with how much, by when, and the main reason; everything else is one tap away', () => {
    render(<AnswerScreen result={SAMPLE_RESULT} sample today={SAMPLE_TODAY} lang="en" t={en} onBack={noop} onDetails={noop} onAsk={noop} onNewBill={noop} onMeter={noop} />)
    expect(screen.getByText(en.sampleBanner)).toBeTruthy()
    expect(screen.getByRole('heading', { name: en.payLabel }).parentElement!.textContent).toContain('Rs 9,600')
    expect(screen.getByText(en.payBy('5 Nov 2026'))).toBeTruthy()
    expect(screen.getByRole('heading', { name: en.mainReasons }).parentElement!.textContent).toContain('unpaid money from earlier bills')
    for (const name of [en.seeDetails, en.askCta, en.newBillCta]) expect(screen.getByRole('button', { name })).toBeTruthy()
  })
})

describe('DetailsScreen', () => {
  it('explains the words printed on the bill', () => {
    render(<DetailsScreen result={SAMPLE_RESULT} history={[SAMPLE_RESULT.bill]} lang="ur" t={ur} onBack={noop} />)
    expect(screen.getByRole('heading', { name: ur.glossaryTitle })).toBeTruthy()
    expect(screen.getByText('بقایا')).toBeTruthy()
  })
})

describe('AskScreen', () => {
  it('asks a ready-made question with one tap', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ answer: 'جواب' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AskScreen bill={SAMPLE_RESULT.bill} t={ur} onBack={noop} />)
    fireEvent.click(screen.getByRole('button', { name: ur.suggestions[0] }))
    await waitFor(() => expect(screen.getByTestId('answer').textContent).toBe('جواب'))
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body)).question).toBe(ur.suggestions[0])
  })
})

describe('Next month plan on the answer', () => {
  const answer = (props: Partial<Parameters<typeof AnswerScreen>[0]> = {}) => render(
    <AnswerScreen result={SAMPLE_RESULT} sample={false} today={SAMPLE_TODAY} lang="en" t={en}
                  onBack={noop} onDetails={noop} onAsk={noop} onNewBill={noop} onMeter={noop} {...props} />)

  it('gives one meter number to look at halfway through the month, and the way back to the lower rate', () => {
    answer()
    const card = screen.getByRole('heading', { name: en.planTitle }).closest('section')!
    expect(card.textContent).toContain(en.planRegaining(3, 3))
    expect(card.textContent).toContain(en.planCheck('6 November 2026', '5200'))
    expect(card.textContent).toContain(en.planCap('21 November 2026', '5300'))
    expect(card.textContent).toContain('Last year in November 2025 you used 110 units.')
  })
  it('offers a calendar reminder for that day and opens the meter check', () => {
    const onMeter = vi.fn()
    answer({ onMeter })
    expect(screen.getByRole('button', { name: en.planRemind('6 Nov 2026') })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.planCheckNow }))
    expect(onMeter).toHaveBeenCalledOnce()
  })
  it('has no reminder on the example bill, and none once the halfway day has passed', () => {
    answer({ sample: true })
    expect(screen.queryByRole('button', { name: en.planRemind('6 Nov 2026') })).toBeNull()
    cleanup()
    answer({ today: '2026-11-10' })
    expect(screen.queryByRole('button', { name: en.planRemind('6 Nov 2026') })).toBeNull()
    expect(screen.getByRole('button', { name: en.planCheckNow })).toBeTruthy()
  })
  it('is left out when the bill has no meter reading', () => {
    answer({ result: { ...SAMPLE_RESULT, fields: { ...SAMPLE_RESULT.fields, current_reading: null } } })
    expect(screen.queryByRole('heading', { name: en.planTitle })).toBeNull()
  })
})

describe('MeterScreen', () => {
  const baseline = { reading: 5100, date: '2026-10-22', month: '2026-10-01', mf: 1 }
  const meter = (props: Partial<Parameters<typeof MeterScreen>[0]> = {}) => render(
    <MeterScreen t={en} lang="en" baseline={baseline} today="2026-11-06" sample={false} savedOnPhone consent={false}
                 onBack={noop} onUploadBill={noop} onForget={noop} {...props} />)

  it('works out a typed reading on the phone, without calling the server', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    meter()
    fireEvent.change(screen.getByLabelText(en.meterLabel), { target: { value: '5240' } })
    fireEvent.click(screen.getByRole('button', { name: en.meterSubmit }))
    const result = screen.getByRole('heading', { name: en.meterResultTitle }).closest('section')!
    expect(result.textContent).toContain(en.meterUsed('140'))
    expect(result.textContent).toContain(en.meterLeft('60'))
    expect(result.textContent).toContain(en.meterRisk('13 November 2026'))
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('asks for digits when the reading is not a number', () => {
    meter()
    fireEvent.change(screen.getByLabelText(en.meterLabel), { target: { value: '52a0' } })
    fireEvent.click(screen.getByRole('button', { name: en.meterSubmit }))
    expect(screen.getByRole('alert').textContent).toBe(en.meterInvalid)
    expect(screen.queryByRole('heading', { name: en.meterResultTitle })).toBeNull()
  })
  it('asks for agreement on the photo button until consent was given this visit', () => {
    meter()
    expect(screen.getByRole('button', { name: en.meterPhotoAgree })).toBeTruthy()
    expect(screen.getByText(en.meterPhotoNotice)).toBeTruthy()
    cleanup()
    meter({ consent: true })
    expect(screen.getByRole('button', { name: en.meterPhoto })).toBeTruthy()
  })
  it('says the reading is kept only on this phone and deletes it on request', () => {
    const onForget = vi.fn()
    meter({ onForget })
    expect(screen.getByText(en.meterSavedNote)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.meterForget }))
    expect(onForget).toHaveBeenCalledOnce()
    expect(screen.getByRole('status').textContent).toBe(en.meterForgotten)
  })
  it('without a bill on this phone, asks for the bill first', () => {
    const onUploadBill = vi.fn()
    meter({ baseline: null, savedOnPhone: false, onUploadBill })
    expect(screen.getByText(en.meterNoBill)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.meterUploadBill }))
    expect(onUploadBill).toHaveBeenCalledOnce()
  })
})
