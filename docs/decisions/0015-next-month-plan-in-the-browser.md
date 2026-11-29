# 0015: Warn before the 200-unit limit, with the plan worked out in the browser and the last reading kept on the phone
- Date: 2026-11-29
- Status: Accepted
- Related: complements [0010](0010-public-site-stores-nothing.md); `frontend/src/lib/plan.ts`, `frontend/src/lib/planText.ts`, `frontend/src/lib/meterStorage.ts`, `frontend/src/lib/ics.ts`, `frontend/src/screens/MeterScreen.tsx`, `backend/app/main.py` (`/meter`), `backend/tests/test_meter.py`

**Context:** Explaining a bill comes after the money is owed. One month over 200 units costs a household the protected rate for 6 months. A mid-month check needs last bill's reading on a later day, but the server stores nothing (0010).

**Decision:** The bill's reading, reading date and history give a target meter number and a calendar file (`.ics`) reminder. The browser does every sum and keeps only reading, date, month and MF in `localStorage`, deletable on the meter screen. `/meter` returns only a photo's number. We rejected a reminder service: it needs phone numbers or accounts.

**Consequences:** Typed readings never leave the phone. A new phone or cleared browser needs the bill again. The forecast is an estimate.

**Revisit when:** BillWise gets accounts, or NEPRA changes the 200-unit rule.
