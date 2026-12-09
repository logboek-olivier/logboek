import { tripKind } from '../model/trip-kind'
import { ChevronRight, Eye, EyeOff } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { formatMoney } from '../format'
import { t } from '../i18n'
import { claimCounts, tripClaims } from '../model/claims'
import { active } from '../model/derive'
import { totals } from '../model/money'
import type { MoneySum } from '../model/money-path'
import { tripResult, type TripResult } from '../domain/geldrapport'
import { booked } from '../domain/geldmodel'
import { eurValue, getRates, subscribeRates } from '../model/rates'
import type { Transaction, Trip } from '../model/types'
import { potsOf, spreadCosts, touchesSpread, tripTrueCost, type SpreadCost } from '../model/spread'
import { currentSettings } from '../model/settings'
import type { Store } from '../storage/store'
import { useInFold } from './Fold'
import { Icon } from './Icon'
import { SalaryDot, salaryAmountText, salaryStateLabel, tripSalary } from './MoneyPath'
import { useCollection } from './useCollection'
import { todayIso } from '../basis/datum'

// Geld van één tocht, verborgen tot Olivier op "Toon bedragen" tikt (studenten kijken mee): het resultaat van de tocht
// (de som van zijn transacties: salaris + fooi + overige inkomsten − uitgaven, kan negatief zijn), inkomsten en uitgaven
// en het salaris met zijn status (src/domain/geldmodel.ts). In "Trip bewerken" daarnaast het salaris (tik = bewerken) en
// de fooien en inkomsten van de tocht, met toevoegen.

/** "€ 1.250,00", met wat zonder koers per valuta blijft erachter. */
export function sumText(sum: MoneySum, sign = false): string {
  const parts = [sum.eur !== 0 || Object.keys(sum.other).length === 0 ? formatMoney(sum.eur, 'EUR') : '', ...Object.entries(sum.other).map(([c, v]) => formatMoney(v, c))].filter(Boolean)
  const text = parts.join(' + ')
  return sign && sum.eur > 0 ? `+${text}` : text
}

const hasAmount = (sum: MoneySum) => sum.eur !== 0 || Object.keys(sum.other).length > 0

/** Het resultaat van een trip als regels: salaris, fooi, overige inkomsten, uitgaven, en het resultaat. */
export function TripResultLines({ result, work = true }: { result: TripResult; /** Training of plezier: geen regels voor salaris en fooi zonder bedrag. */ work?: boolean }) {
  const negative = result.result.eur < 0
  return (
    <div className="stack-sm trip-result">
      <p className="row">
        <strong className="grow">{t('tripResult.title')}</strong>
        <strong className={`num ${negative ? 'negative' : 'positive'}`}>{sumText(result.result)}</strong>
      </p>
      <ul className="plain-list">
        {(work || hasAmount(result.salary)) && (
          <li className="row muted small">
            <span className="grow">{t(result.salaryExpected ? 'tripResult.salaryExpected' : 'tripResult.salary')}</span>
            <span className="num">{sumText(result.salary)}</span>
          </li>
        )}
        {(work || hasAmount(result.tips)) && (
          <li className="row muted small">
            <span className="grow">{t('tripResult.tips')}</span>
            <span className="num">{sumText(result.tips)}</span>
          </li>
        )}
        {hasAmount(result.otherIncome) && (
          <li className="row muted small">
            <span className="grow">{t('tripResult.otherIncome')}</span>
            <span className="num">{sumText(result.otherIncome)}</span>
          </li>
        )}
        <li className="row muted small">
          <span className="grow">{t('tripResult.costs')}</span>
          <span className="num">−{sumText(result.costs)}</span>
        </li>
      </ul>
      {hasAmount(result.openClaims) && <p className="muted small">{t('tripResult.openClaims', { amount: sumText(result.openClaims) })}</p>}
    </div>
  )
}

/** Wat een verdeelde uitgave heet: de omschrijving, anders de soort. */
export function spreadLabel(tx: Transaction): string {
  return tx.note?.trim() || t(`costCategory.${tx.category ?? 'overig'}`)
}

/** Wat een verdeeld bedrag heet: de naam van het potje, anders de omschrijving of soort van de uitgave. */
export function costLabel(cost: SpreadCost): string {
  return cost.pot ? cost.pot.name : cost.tx ? spreadLabel(cost.tx) : ''
}

/**
 * Eigenlijke kosten van deze week (src/model/spread.ts), alleen een overzicht: het resultaat van de trip, de verdeelde
 * uitgaven die hier betaald zijn eruit, en het aandeel van elk potje en elke verdeelde uitgave waar deze week onder valt
 * erbij, per soort (training, reizen en transfers, uitrusting, overig).
 */
export function TrueCostLines({ trip, result, costs }: { trip: Trip; result: MoneySum; costs: readonly SpreadCost[] }) {
  const view = tripTrueCost(trip, result, costs)
  const negative = view.trueResult.eur < 0
  return (
    <div className="stack-sm trip-result" data-testid="true-cost">
      <p className="row">
        <strong className="grow">{t('spread.trueTitle')}</strong>
      </p>
      <ul className="plain-list">
        <li className="row muted small">
          <span className="grow">{t('spread.result')}</span>
          <span className="num">{sumText(result)}</span>
        </li>
        {view.paidHere.map((p) => (
          <li key={`paid-${p.cost.key}`} className="row muted small">
            <span className="grow">{t('spread.paidHere', { label: costLabel(p.cost) })}</span>
            <span className="num">+{sumText(p.amount)}</span>
          </li>
        ))}
        {view.byCategory.map((group) => (
          <li key={group.category} data-testid={`true-cost-${group.category}`}>
            <p className="row small">
              <span className="grow">{t(`potCategory.${group.category}`)}</span>
              <span className="num">−{sumText(group.sum)}</span>
            </p>
            <ul className="plain-list true-cost-shares">
              {group.shares.map((s) => (
                <li key={`share-${s.cost.key}`} className="row muted small">
                  <span className="grow">{t('spread.share', { label: costLabel(s.cost), total: sumText(s.cost.total), weeks: s.cost.weeks })}</span>
                  <span className="num">−{sumText(s.amount)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="row">
        <strong className="grow">{t('spread.trueResult')}</strong>
        <strong className={`num ${negative ? 'negative' : 'positive'}`}>{sumText(view.trueResult)}</strong>
      </p>
    </div>
  )
}

/**
 * Inkomsten en uitgaven van de tocht (Deze trip en het tripoverzicht), verborgen tot "Toon bedragen": het resultaat van
 * de tocht, inkomsten en uitgaven, en het salaris met zijn status.
 */
export function TripMoneySection({ store, trip, heading = 'h2' }: { store: Store; trip: Trip; heading?: 'h2' | 'h3' }) {
  const all = useCollection(store, 'transactions.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const claims = tripClaims(useCollection(store, 'claims.json.enc'), trip.id)
  const counts = claimCounts(claims)
  const own = active(all).filter((tx) => tx.tripId === trip.id)
  useSyncExternalStore(subscribeRates, getRates)
  const [shown, setShown] = useState(false)
  const inFold = useInFold()
  const { salary, state } = tripSalary(trip, legs, all, todayIso())
  const trips = useCollection(store, 'trips.json.enc')
  const pots = potsOf(currentSettings(useCollection(store, 'settings.json.enc')))
  const spread = spreadCosts(all, trips, legs, todayIso(), pots)
  const spreadHere = touchesSpread(trip.id, spread)
  if (own.length === 0 && !spreadHere) return null
  const real = booked(own)
  const sum = totals(real)
  const provisional = own.some((tx) => eurValue(tx)?.provisional)
  const Heading = heading
  const salaryText = salary ? (state === null ? t('salaryStatus.geen') : t('salary.lineShort', { amount: salaryAmountText(trip, all), status: salaryStateLabel(state) })) : ''
  return (
    <div className="section">
      <div className="section-head">
        {inFold ? <span /> : <Heading>{t('week.money')}</Heading>}
        <button className="btn link small" onClick={() => setShown(!shown)} aria-pressed={shown}>
          <Icon icon={shown ? EyeOff : Eye} />
          {t(shown ? 'week.hideAmounts' : 'week.showAmounts')}
        </button>
      </div>
      {shown ? (
        <div className="stack-sm">
          <TripResultLines result={tripResult(trip, all)} work={tripKind(trip, legs).kind === 'werk'} />
          {spreadHere && <TrueCostLines trip={trip} result={tripResult(trip, all).result} costs={spread} />}
          <dl className="grid">
            <div className="stat">
              <dt>{t('week.income')}</dt>
              <dd>{formatMoney(sum.incomeEur, 'EUR')}</dd>
            </div>
            <div className="stat">
              <dt>{t('week.costs')}</dt>
              <dd>{formatMoney(sum.costsEur, 'EUR')}</dd>
            </div>
          </dl>
          {Object.entries(sum.other).map(([c, v]) => (
            <p key={c} className="muted small">
              {t('money.noRateFor', { currency: c })}: +{formatMoney(v.income, c)} −{formatMoney(v.costs, c)}
            </p>
          ))}
          {provisional && <p className="muted small">{t('money.provisionalHint')}</p>}
          {salary && (
            <p className="salary-line row">
              <SalaryDot state={state} />
              <span>{salaryText}</span>
            </p>
          )}
          {claims.length > 0 && <p className="muted small">{t('claims.counts', { open: counts.open, submitted: counts.ingediend, repaid: counts.terugbetaald })}</p>}
        </div>
      ) : (
        <p className="muted small">
          <Icon icon={ChevronRight} />
          {[real.length > 0 ? t('week.amountsHidden', { n: real.length }) : spreadHere ? t('spread.trueTitle') : '', salary ? t('salary.hiddenLine', { status: state === null ? t('salaryStatus.geen') : salaryStateLabel(state) }) : ''].filter(Boolean).join(' · ')}
        </p>
      )}
    </div>
  )
}
