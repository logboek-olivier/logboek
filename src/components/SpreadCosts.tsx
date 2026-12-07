import { Plus, Split, Trash2, X } from 'lucide-react'
import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { todayIso } from '../basis/datum'
import { formatDate, formatMoney } from '../format'
import { t } from '../i18n'
import { organisationLabel } from '../i18n/labels'
import { nameWithCounter, tripCounters } from '../model/counters'
import { active } from '../model/derive'
import { currentSettings } from '../model/settings'
import { POT_CATEGORIES, canSpread, potsOf, spreadCosts, type SpreadCost } from '../model/spread'
import { getRates, subscribeRates } from '../model/rates'
import { newId, type CostPot, type PotCategory, type Spread, type Transaction } from '../model/types'
import { addSums, emptySum } from '../model/money-path'
import { potjeOpslaan, potjeUitgaven, potjeVerwijderen } from '../domain/geld'
import type { Store } from '../storage/store'
import type { Notify } from './EditSheets'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { PotCategoryButtons, SpreadRangeFields, rangeDefaults, spreadOfRange } from './SpreadFields'
import { costLabel, spreadLabel, sumText } from './TripMoney'
import { useCollection } from './useCollection'

/** Over welke weken: "Werk- en trainingsweken bij Sailing Virgins · vanaf 1 nov 2026". */
export function spreadOverText(spread: Spread): string {
  const over = spread.org ? t('spread.workWeeksAt', { org: organisationLabel(spread.org) }) : t('spread.allWater')
  const range = spread.to ? t('spread.range', { from: formatDate(spread.from), to: formatDate(spread.to) }) : t('spread.rangeFrom', { from: formatDate(spread.from) })
  return `${over} · ${range}`
}

/** "€ 1.000,00 over 3 weken (0 gedaan) · € 333,33 per week". */
function costLine(cost: SpreadCost): string {
  const amount = sumText(cost.total)
  if (cost.weeks === 0 || !cost.perWeek) return t('spread.listNoWeeks', { amount })
  return t('spread.listLine', { amount, weeks: cost.weeks, done: cost.weeksDone, perWeek: sumText(cost.perWeek) })
}

/**
 * Geld → Werkelijk: de verdeelde kosten (src/model/spread.ts), alleen een overzicht. Per soort (training, reizen en
 * transfers, uitrusting, overig) de potjes en losse verdeelde uitgaven: het bedrag, over hoeveel weken (gedaan en
 * gepland) en wat dat nu per week is. Een potje opent zijn blad (uitgaven erin of eruit, bewerken, verwijderen).
 */
export function SpreadCostsSection({ store, notify }: { store: Store; notify: Notify }) {
  const transactions = useCollection(store, 'transactions.json.enc')
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const settings = currentSettings(useCollection(store, 'settings.json.enc'))
  useSyncExternalStore(subscribeRates, getRates)
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const pots = potsOf(settings)
  const costs = spreadCosts(transactions, trips, legs, todayIso(), pots)
  // Zonder iets verdeeld alleen als er uitgaven zijn om in een potje te stoppen.
  if (costs.length === 0 && !active(transactions).some(canSpread)) return null
  const counters = tripCounters(trips, legs, settings)
  const openPot = pots.find((p) => p.id === open)
  return (
    <div className="section card card-body stack-sm" data-testid="spread-costs">
      <div className="section-head">
        <h2>
          <Icon icon={Split} />
          {t('spread.listTitle')}
        </h2>
        <button type="button" className="btn link small" onClick={() => setCreating(true)}>
          <Icon icon={Plus} />
          {t('pot.create')}
        </button>
      </div>
      {POT_CATEGORIES.map((category) => {
        const own = costs.filter((c) => c.category === category)
        if (own.length === 0) return null
        const total = emptySum()
        for (const c of own) addSums(total, c.total)
        return (
          <div key={category} className="stack-sm" data-testid={`spread-group-${category}`}>
            <p className="row">
              <strong className="grow">{t(`potCategory.${category}`)}</strong>
              <span className="num">{sumText(total)}</span>
            </p>
            <ul className="plain-list stack-sm">
              {own.map((c) =>
                c.pot ? (
                  <li key={c.key}>
                    <button type="button" className="row-button" onClick={() => setOpen(c.pot!.id)} data-testid="pot-row">
                      <span className="grow">
                        <strong>{costLabel(c)}</strong> · {costLine(c)}
                        <br />
                        <span className="muted small">
                          {t('pot.members', { count: c.members.length })} · {spreadOverText(c.spread)}
                        </span>
                      </span>
                    </button>
                  </li>
                ) : (
                  <li key={c.key}>
                    <details>
                      <summary>
                        <strong>{costLabel(c)}</strong> · {costLine(c)}
                        <br />
                        <span className="muted small">{spreadOverText(c.spread)}</span>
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
                ),
              )}
            </ul>
          </div>
        )
      })}
      {openPot && <PotSheet store={store} notify={notify} pot={openPot} cost={costs.find((c) => c.key === `pot:${openPot.id}`)} onClose={() => setOpen(null)} />}
      {creating && <PotEditSheet store={store} notify={notify} onClose={() => setCreating(false)} onSaved={(id) => setOpen(id)} />}
    </div>
  )
}

/** Een potje bekijken: wat erin zit, over welke weken, en uitgaven erin of eruit. Bewerken via het potlood. */
function PotSheet({ store, notify, pot, cost, onClose }: { store: Store; notify: Notify; pot: CostPot; cost: SpreadCost | undefined; onClose: () => void }) {
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const settings = currentSettings(useCollection(store, 'settings.json.enc'))
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const counters = tripCounters(trips, legs, settings)
  const members = cost?.members ?? []
  async function remove(tx: Transaction) {
    const undo = await potjeUitgaven(store, pot.id, [], [tx.id])
    notify(t('pot.removed'), undo)
  }
  if (editing) return <PotEditSheet store={store} notify={notify} pot={pot} onClose={() => setEditing(false)} onDeleted={onClose} />
  if (adding) return <PotAddSheet store={store} notify={notify} pot={pot} onClose={() => setAdding(false)} />
  return (
    <Sheet title={pot.name} kicker={t('pot.kicker')} onClose={onClose} onEdit={() => setEditing(true)}>
      <div className="stack" data-testid="pot-sheet">
        <p>
          {t(`potCategory.${pot.category}`)} · {spreadOverText(pot.spread)}
        </p>
        {cost && <p data-testid="pot-line">{costLine(cost)}</p>}
        <div className="stack-sm">
          <h3>{t('pot.memberTitle')}</h3>
          {members.length === 0 ? (
            <p className="muted small">{t('pot.empty')}</p>
          ) : (
            <ul className="plain-list stack-sm">
              {members.map((m) => (
                <li key={m.id} className="row" data-testid="pot-member">
                  <span className="grow">
                    {spreadLabel(m)}
                    <br />
                    <span className="muted small">{formatDate(m.date)}</span>
                  </span>
                  <span className="num">{formatMoney(m.amount, m.currency)}</span>
                  <button type="button" className="btn icon" aria-label={t('pot.removeOne', { label: spreadLabel(m) })} onClick={() => void remove(m)}>
                    <Icon icon={X} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <Icon icon={Plus} />
            {t('pot.add')}
          </button>
        </div>
        {cost && cost.over.length > 0 && (
          <details>
            <summary>{t('pot.weeks', { count: cost.weeks })}</summary>
            <ul className="plain-list small">
              {cost.over.map((w) => (
                <li key={w.trip.id} className={`row${w.planned ? ' muted' : ''}`}>
                  <span className="grow">{nameWithCounter(w.trip, counters.get(w.trip.id))}</span>
                  <span>{formatDate(w.start)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Sheet>
  )
}

/** Uitgaven in een potje stoppen: alle gewone uitgaven die niet al in een ander potje zitten, nieuwste eerst. */
function PotAddSheet({ store, notify, pot, onClose }: { store: Store; notify: Notify; pot: CostPot; onClose: () => void }) {
  const transactions = useCollection(store, 'transactions.json.enc')
  const pots = potsOf(currentSettings(useCollection(store, 'settings.json.enc')))
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const q = query.trim().toLowerCase()
  const candidates = active(transactions)
    .filter((tx) => canSpread(tx) && !pots.some((p) => p.id === tx.potId))
    .filter((tx) => !q || spreadLabel(tx).toLowerCase().includes(q) || tx.date.includes(q))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    .slice(0, 100)
  function toggle(id: string) {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChosen(next)
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (chosen.size === 0 || busy) return
    setBusy(true)
    try {
      const undo = await potjeUitgaven(store, pot.id, [...chosen], [])
      onClose()
      notify(t('pot.added', { count: chosen.size }), undo)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={t('pot.addTitle', { name: pot.name })} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label>
          {t('pot.search')}
          <input type="search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {candidates.length === 0 ? (
          <p className="muted small">{t('pot.noCandidates')}</p>
        ) : (
          <ul className="plain-list stack-sm">
            {candidates.map((tx) => (
              <li key={tx.id}>
                <label className="check row" data-testid="pot-candidate">
                  <input type="checkbox" checked={chosen.has(tx.id)} onChange={() => toggle(tx.id)} />
                  <span className="grow">
                    {spreadLabel(tx)}
                    {tx.spread && <span className="muted small"> · {t('pot.ownSpread')}</span>}
                    <br />
                    <span className="muted small">{formatDate(tx.date)}</span>
                  </span>
                  <span className="num">{formatMoney(tx.amount, tx.currency)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="sheet-actions">
          <button className="btn primary" type="submit" disabled={chosen.size === 0 || busy}>
            {t('pot.addCount', { count: chosen.size })}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** Een potje maken of bewerken: naam, soort en over welke weken; onderaan verwijderen (de uitgaven blijven staan). */
function PotEditSheet({ store, notify, pot, onClose, onSaved, onDeleted }: { store: Store; notify: Notify; pot?: CostPot; onClose: () => void; onSaved?: (id: string) => void; onDeleted?: () => void }) {
  const trips = useCollection(store, 'trips.json.enc')
  const today = todayIso()
  const [name, setName] = useState(pot?.name ?? '')
  const [category, setCategory] = useState<PotCategory>(pot?.category ?? 'training')
  const [range, setRange] = useState(() =>
    pot ? { org: pot.spread.org ?? '', from: pot.spread.from, to: pot.spread.to ?? '' } : rangeDefaults(today, active(trips).find((x) => x.startDate && x.endDate && x.startDate <= today && today <= x.endDate)),
  )
  const [busy, setBusy] = useState(false)
  const spread = spreadOfRange(range)
  const valid = !!spread && name.trim() !== ''
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!spread || !valid || busy) return
    setBusy(true)
    try {
      const id = pot?.id ?? newId()
      const undo = await potjeOpslaan(store, { id, name: name.trim(), category, spread })
      onClose()
      notify(t('toast.saved'), undo)
      if (!pot) onSaved?.(id)
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!pot || busy) return
    setBusy(true)
    try {
      const undo = await potjeVerwijderen(store, pot.id)
      onClose()
      onDeleted?.()
      notify(t('toast.deleted'), undo)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={pot ? t('pot.editTitle') : t('pot.create')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label>
          {t('pot.name')}
          <input type="text" autoComplete="off" value={name} placeholder={t('pot.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
        </label>
        <PotCategoryButtons value={category} onChange={setCategory} />
        <SpreadRangeFields value={range} onChange={setRange} />
        {!spread && <p className="small negative">{t('spread.invalid')}</p>}
        <div className="sheet-actions">
          <button className="btn primary" type="submit" disabled={!valid || busy}>
            {t('common.save')}
          </button>
          {pot && (
            <button className="btn danger" type="button" disabled={busy} onClick={() => void remove()}>
              <Icon icon={Trash2} />
              {t('pot.delete')}
            </button>
          )}
        </div>
      </form>
    </Sheet>
  )
}
