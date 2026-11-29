import { useCallback, useState } from 'react'
import { clearBaseline, loadBaseline, saveBaseline } from '../lib/meterStorage'
import type { Baseline } from '../lib/plan'

/** The meter reading saved on this phone, with ways to replace it and to delete it. */
export function useMeterBaseline() {
  const [saved, setSaved] = useState<Baseline | null>(() => loadBaseline())
  const save = useCallback((baseline: Baseline) => {
    saveBaseline(baseline)
    setSaved(baseline)
  }, [])
  const clear = useCallback(() => {
    clearBaseline()
    setSaved(null)
  }, [])
  return { saved, save, clear }
}
