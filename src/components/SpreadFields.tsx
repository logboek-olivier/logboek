import { addDays, todayIso } from '../basis/datum'
import { organisations, tripOrganisation } from '../basis/organisatie'
import { formatMoney } from '../format'
import { t } from '../i18n'
import { organisationLabel } from '../i18n/labels'
import { round2 } from '../basis/bedrag'
import { currentSettings } from '../model/settings'
import { categoryOfExpense, POT_CATEGORIES, potsOf, spreadWeeks } from '../model/spread'
import { newId, type CostCategory, type CostPot, type Currency, type PotCategory, type Spread, type Transaction, type Trip } from '../model/types'
import type { Store } from '../storage/store'
import { useCollection } from './useCollection'

// "Verdelen over weken" bij een uitgave (src/model/spread.ts): alleen voor het overzicht "Eigenlijke kosten" van een
// week. De uitgave blijft staan waar hij betaald is. Een uitgave gaat in een potje (alle Ubers en de cursus van een
// Yachtmaster-week samen) of wordt op zichzelf verdeeld.

/** Niet verdelen (''), alleen deze uitgave ('eigen'), een nieuw potje ('nieuw'), of het id van een bestaand potje. */
export type SpreadMode = string

export interface SpreadDraft {
  mode: SpreadMode
  /** Leeg = alle weken op het water. */
  org: string
  from: string
  to: string
  /** Alleen bij een nieuw potje. */
  name: string
  category: PotCategory
}

/** Wat er bij Opslaan gebeurt: verdelen op zichzelf, in een potje (eventueel nieuw), of niet. */
export interface SpreadChoice {
  spread: Spread | null
  potId: string | null
  newPot?: CostPot
}

export function draftFromSpread(tx: Pick<Transaction, 'spread' | 'potId'> | undefined, date: string, trip: Trip | undefined, category: CostCategory, pots: readonly CostPot[]): SpreadDraft {
  const potCategory = categoryOfExpense({ category })
  if (tx?.potId && pots.some((p) => p.id === tx.potId)) return { ...rangeDefaults(date, trip), mode: tx.potId, name: '', category: potCategory }
  if (tx?.spread) return { mode: 'eigen', org: tx.spread.org ?? '', from: tx.spread.from, to: tx.spread.to ?? '', name: '', category: potCategory }
  return { ...rangeDefaults(date, trip), mode: '', name: '', category: potCategory }
}

/** Standaard de organisatie van de periode van de uitgave, anders de eerste organisatie; vanaf de datum. */
export function rangeDefaults(date: string, trip: Trip | undefined): Pick<SpreadDraft, 'org' | 'from' | 'to'> {
  const org = (trip && (tripOrganisation(trip) ?? trip.organisation)) || ''
  return { org: organisations().some((o) => o.id === org) ? org : (organisations()[0]?.id ?? ''), from: date, to: '' }
}

/** De verdeling uit de velden; undefined = ongeldig. */
export function spreadOfRange(draft: Pick<SpreadDraft, 'org' | 'from' | 'to'>): Spread | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.from)) return undefined
  if (draft.to && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.to) || draft.to < draft.from)) return undefined
  return { ...(draft.org ? { org: draft.org } : {}), from: draft.from, ...(draft.to ? { to: draft.to } : {}) }
}

/** De keuze om op te slaan; undefined = ongeldig (Opslaan staat dan uit). */
export function choiceFromDraft(draft: SpreadDraft, pots: readonly CostPot[]): SpreadChoice | undefined {
  if (draft.mode === '') return { spread: null, potId: null }
  if (draft.mode === 'eigen') {
    const spread = spreadOfRange(draft)
    return spread ? { spread, potId: null } : undefined
  }
  if (draft.mode === 'nieuw') {
    const spread = spreadOfRange(draft)
    if (!spread || !draft.name.trim()) return undefined
    const pot: CostPot = { id: newId(), name: draft.name.trim(), category: draft.category, spread }
    return { spread: null, potId: pot.id, newPot: pot }
  }
  return pots.some((p) => p.id === draft.mode) ? { spread: null, potId: draft.mode } : { spread: null, potId: null }
}

/** Een jaar vanaf een datum: tot en met de dag ervoor, een jaar later (een verzekering van een jaar). */
export function yearFrom(from: string): string {
  const [y, m, d] = from.split('-')
  return addDays(`${Number(y) + 1}-${m}-${d}`, -1)
}

type Range = Pick<SpreadDraft, 'org' | 'from' | 'to'>

/** Over welke weken, vanaf en tot en met: voor een losse uitgave en voor een potje. */
export function SpreadRangeFields({ value, onChange }: { value: Range; onChange: (next: Range) => void }) {
  const orgs = organisations()
  const extra = value.org && !orgs.some((o) => o.id === value.org) ? [value.org] : []
  return (
    <>
      <label>
        {t('spread.over')}
        <select value={value.org} onChange={(e) => onChange({ org: e.target.value, from: value.from, to: value.to })}>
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
          <input type="date" value={value.from} onChange={(e) => onChange({ org: value.org, from: e.target.value, to: value.to })} />
        </label>
        <label>
          {t('spread.to')}
          <input type="date" value={value.to} min={value.from} onChange={(e) => onChange({ org: value.org, from: value.from, to: e.target.value })} />
        </label>
      </div>
      {/^\d{4}-\d{2}-\d{2}$/.test(value.from) && (
        <button type="button" className="btn link small" onClick={() => onChange({ org: value.org, from: value.from, to: yearFrom(value.from) })}>
          {t('spread.oneYear')}
        </button>
      )}
    </>
  )
}

/** Soort van een potje als knoppen: training, reizen en transfers, uitrusting, overig. */
export function PotCategoryButtons({ value, onChange }: { value: PotCategory; onChange: (next: PotCategory) => void }) {
  return (
    <div className="type-buttons" role="radiogroup" aria-label={t('pot.category')}>
      {POT_CATEGORIES.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} className={`chip${value === c ? ' active' : ''}`} onClick={() => onChange(c)}>
          {t(`potCategory.${c}`)}
        </button>
      ))}
    </div>
  )
}

export function SpreadFields({ store, value, onChange, amount, currency }: { store: Store; value: SpreadDraft; onChange: (next: SpreadDraft) => void; amount: number | null; currency: Currency }) {
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const pots = potsOf(currentSettings(useCollection(store, 'settings.json.enc')))
  const pot = pots.find((p) => p.id === value.mode)
  const own = value.mode === 'eigen' || value.mode === 'nieuw'
  const spread = pot ? pot.spread : own ? spreadOfRange(value) : undefined
  const over = spread ? spreadWeeks(spread, trips, legs, todayIso()) : []
  const weeks = over.reduce((n, w) => n + w.weeks, 0)
  const done = over.filter((w) => !w.planned).reduce((n, w) => n + w.weeks, 0)
  return (
    <div className="stack-sm">
      <label>
        {t('spread.toggle')}
        <select value={pot || own ? value.mode : ''} onChange={(e) => onChange({ ...value, mode: e.target.value })} data-testid="spread-mode">
          <option value="">{t('spread.none')}</option>
          {pots.map((p) => (
            <option key={p.id} value={p.id}>
              {t('spread.inPot', { name: p.name })}
            </option>
          ))}
          <option value="nieuw">{t('spread.newPot')}</option>
          <option value="eigen">{t('spread.onlyThis')}</option>
        </select>
      </label>
      {value.mode === 'nieuw' && (
        <>
          <label>
            {t('pot.name')}
            <input type="text" autoComplete="off" value={value.name} placeholder={t('pot.namePlaceholder')} onChange={(e) => onChange({ ...value, name: e.target.value })} />
          </label>
          <PotCategoryButtons value={value.category} onChange={(category) => onChange({ ...value, category })} />
        </>
      )}
      {own && <SpreadRangeFields value={value} onChange={(next) => onChange({ ...value, ...next })} />}
      {(pot || own) &&
        (spread === undefined ? (
          <p className="small negative">{t('spread.invalid')}</p>
        ) : (
          <p className="muted small" data-testid="spread-preview">
            {weeks === 0
              ? t('spread.noWeeks')
              : pot
                ? t('spread.potPreview', { weeks, done, planned: weeks - done })
                : t('spread.preview', {
                    weeks,
                    done,
                    planned: weeks - done,
                    perWeek: amount !== null && amount > 0 ? formatMoney(round2(amount / weeks), currency) : '–',
                  })}
          </p>
        ))}
      {value.mode === 'nieuw' && spread && !value.name.trim() && <p className="small negative">{t('pot.nameMissing')}</p>}
    </div>
  )
}
