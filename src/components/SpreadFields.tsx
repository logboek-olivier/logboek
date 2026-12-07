import { addDays, todayIso } from '../basis/datum'
import { organisations, tripOrganisation } from '../basis/organisatie'
import { formatMoney } from '../format'
import { t } from '../i18n'
import { organisationLabel } from '../i18n/labels'
import { round2 } from '../basis/bedrag'
import { spreadWeeks } from '../model/spread'
import type { Currency, Spread, Trip } from '../model/types'
import type { Store } from '../storage/store'
import { useCollection } from './useCollection'

// "Verdelen over weken" bij een uitgave (src/model/spread.ts): alleen voor het overzicht "Eigenlijke kosten" van een
// week. De uitgave blijft staan waar hij betaald is.

export interface SpreadDraft {
  on: boolean
  /** Leeg = alle weken op het water. */
  org: string
  from: string
  to: string
}

export function draftFromSpread(spread: Spread | undefined, date: string, trip?: Trip): SpreadDraft {
  if (spread) return { on: true, org: spread.org ?? '', from: spread.from, to: spread.to ?? '' }
  // Standaard de organisatie van de periode van de uitgave, anders de eerste organisatie.
  const org = (trip && (tripOrganisation(trip) ?? trip.organisation)) || ''
  return { on: false, org: organisations().some((o) => o.id === org) ? org : (organisations()[0]?.id ?? ''), from: date, to: '' }
}

/** De verdeling om op te slaan: null = niet verdelen; undefined = ongeldig (Opslaan staat dan uit). */
export function spreadFromDraft(draft: SpreadDraft): Spread | null | undefined {
  if (!draft.on) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.from)) return undefined
  if (draft.to && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.to) || draft.to < draft.from)) return undefined
  return { ...(draft.org ? { org: draft.org } : {}), from: draft.from, ...(draft.to ? { to: draft.to } : {}) }
}

/** Een jaar vanaf een datum: tot en met de dag ervoor, een jaar later (een verzekering van een jaar). */
export function yearFrom(from: string): string {
  const [y, m, d] = from.split('-')
  return addDays(`${Number(y) + 1}-${m}-${d}`, -1)
}

export function SpreadFields({ store, value, onChange, amount, currency }: { store: Store; value: SpreadDraft; onChange: (next: SpreadDraft) => void; amount: number | null; currency: Currency }) {
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const spread = spreadFromDraft(value)
  const over = spread ? spreadWeeks(spread, trips, legs, todayIso()) : []
  const weeks = over.reduce((n, w) => n + w.weeks, 0)
  const done = over.filter((w) => !w.planned).reduce((n, w) => n + w.weeks, 0)
  const orgs = organisations()
  const extra = value.org && !orgs.some((o) => o.id === value.org) ? [value.org] : []
  return (
    <div className="stack-sm">
      <label className="check">
        <input type="checkbox" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} />
        {t('spread.toggle')}
      </label>
      {value.on && (
        <>
          <label>
            {t('spread.over')}
            <select value={value.org} onChange={(e) => onChange({ ...value, org: e.target.value })}>
              {[...orgs.map((o) => o.id), ...extra].map((id) => (
                <option key={id} value={id}>
                  {t('spread.workWeeksAt', { org: organisationLabel(id) })}
                </option>
              ))}
              <option value="">{t('spread.allWater')}</option>
            </select>
          </label>
          <div className="two">
            <label>
              {t('spread.from')}
              <input type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
            </label>
            <label>
              {t('spread.to')}
              <input type="date" value={value.to} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value })} />
            </label>
          </div>
          {/^\d{4}-\d{2}-\d{2}$/.test(value.from) && (
            <button type="button" className="btn link small" onClick={() => onChange({ ...value, to: yearFrom(value.from) })}>
              {t('spread.oneYear')}
            </button>
          )}
          {spread === undefined ? (
            <p className="small negative">{t('spread.invalid')}</p>
          ) : (
            <p className="muted small" data-testid="spread-preview">
              {weeks === 0
                ? t('spread.noWeeks')
                : t('spread.preview', {
                    weeks,
                    done,
                    planned: weeks - done,
                    perWeek: amount !== null && amount > 0 ? formatMoney(round2(amount / weeks), currency) : '–',
                  })}
            </p>
          )}
        </>
      )}
    </div>
  )
}
