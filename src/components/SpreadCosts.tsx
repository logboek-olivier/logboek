import { Split } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { todayIso } from '../basis/datum'
import { formatDate, formatMoney } from '../format'
import { t } from '../i18n'
import { organisationLabel } from '../i18n/labels'
import { nameWithCounter, tripCounters } from '../model/counters'
import { currentSettings } from '../model/settings'
import { spreadCosts, type SpreadCost } from '../model/spread'
import { getRates, subscribeRates } from '../model/rates'
import type { Store } from '../storage/store'
import { Icon } from './Icon'
import { spreadLabel } from './TripMoney'
import { useCollection } from './useCollection'

/** Over welke weken: "Werkweken bij Sailing Virgins · vanaf 1 nov 2026". */
export function spreadOverText(cost: SpreadCost): string {
  const over = cost.spread.org ? t('spread.workWeeksAt', { org: organisationLabel(cost.spread.org) }) : t('spread.allWater')
  const range = cost.spread.to ? t('spread.range', { from: formatDate(cost.spread.from), to: formatDate(cost.spread.to) }) : t('spread.rangeFrom', { from: formatDate(cost.spread.from) })
  return `${over} · ${range}`
}

/**
 * Geld → Werkelijk: de verdeelde kosten (src/model/spread.ts), alleen een overzicht. Per uitgave het bedrag, over hoeveel
 * weken (gedaan en gepland) en wat dat nu per week is; uit te klappen tot de weken zelf.
 */
export function SpreadCostsSection({ store }: { store: Store }) {
  const transactions = useCollection(store, 'transactions.json.enc')
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const settings = currentSettings(useCollection(store, 'settings.json.enc'))
  useSyncExternalStore(subscribeRates, getRates)
  const costs = spreadCosts(transactions, trips, legs, todayIso())
  if (costs.length === 0) return null
  const counters = tripCounters(trips, legs, settings)
  return (
    <div className="section card card-body stack-sm" data-testid="spread-costs">
      <div className="section-head">
        <h2>
          <Icon icon={Split} />
          {t('spread.listTitle')}
        </h2>
      </div>
      <ul className="plain-list stack-sm">
        {costs.map((c) => {
          const amount = formatMoney(c.tx.amount, c.tx.currency)
          const perWeek = c.perWeekEur !== null ? formatMoney(c.perWeekEur, 'EUR') : c.perWeek !== null ? formatMoney(c.perWeek, c.tx.currency) : '–'
          return (
            <li key={c.tx.id}>
              <details>
                <summary>
                  <strong>{spreadLabel(c.tx)}</strong> · {c.weeks > 0 ? t('spread.listLine', { amount, weeks: c.weeks, done: c.weeksDone, perWeek }) : t('spread.listNoWeeks', { amount })}
                  <br />
                  <span className="muted small">{spreadOverText(c)}</span>
                </summary>
                <ul className="plain-list small">
                  {c.over.map((w) => (
                    <li key={w.trip.id} className={`row${w.planned ? ' muted' : ''}`}>
                      <span className="grow">{nameWithCounter(w.trip, counters.get(w.trip.id))}</span>
                      <span>{formatDate(w.start)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
