import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { canSpread, potsOf, spreadCosts, spreadWeeks, tripTrueCost, validSpread } from '../src/model/spread'
import { emptySum } from '../src/model/money-path'
import type { CostPot, Transaction, Trip } from '../src/model/types'
import { potjeOpslaan, potjeUitgaven, potjeVerwijderen, uitgaveBewerken, uitgaveToevoegen } from '../src/domain/geld'
import { currentSettings } from '../src/model/settings'
import { tripResult } from '../src/domain/geldrapport'
import { GithubClient } from '../src/storage/github'
import { openLogboekDb } from '../src/storage/idb'
import { Store } from '../src/storage/store'
import { FakeGithub } from './helpers/fake-github'
import { put, putMany } from './helpers/schrijf'

// Kosten verdelen over weken (src/model/spread.ts): alleen een overzicht. De uitgave blijft waar hij betaald is; per
// week staat het aandeel, uitgerekend over alle weken (gedaan en gepland), dus kleiner naarmate er weken bij komen.
// Alle namen en bedragen zijn verzonnen.

const NOW = '2026-12-07T10:00:00.000Z'
const TODAY = '2026-12-07'

const week = (id: string, startDate: string, extra: Partial<Trip> = {}): Trip => {
  const [y, m, d] = startDate.split('-').map(Number)
  const end = new Date(Date.UTC(y!, m! - 1, d! + 6)).toISOString().slice(0, 10)
  return { id, name: `Nepweek ${id}`, kind: 'werk', type: 'training-geven', organisation: 'sailing-virgins', startDate, endDate: end, updatedAt: NOW, deletedAt: null, ...extra }
}

/** n weken achter elkaar vanaf een maandag. */
function weeks(prefix: string, first: string, n: number, extra: Partial<Trip> = {}): Trip[] {
  const out: Trip[] = []
  const [y, m, d] = first.split('-').map(Number)
  for (let i = 0; i < n; i++) out.push(week(`${prefix}${i + 1}`, new Date(Date.UTC(y!, m! - 1, d! + 7 * i)).toISOString().slice(0, 10), extra))
  return out
}

const expense = (id: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  date: '2026-10-01',
  kind: 'investering',
  amount,
  currency: 'EUR',
  source: 'overig',
  category: 'opleiding',
  updatedAt: NOW,
  deletedAt: null,
  ...extra,
})

describe('verdelen over weken', () => {
  it('verzekering: $750 over 15 weken is $50 per week, over 30 weken $25', () => {
    const insurance = expense('verz', 750, { currency: 'USD', amountEur: 700, kind: 'kosten', category: 'overig', note: 'Nepverzekering', spread: { from: '2026-10-01', to: '2027-09-30' } })
    const first = weeks('a', '2026-10-05', 15)
    const [now] = spreadCosts([insurance], first, [], TODAY)
    expect(now).toMatchObject({ weeks: 15, perWeek: { eur: 46.67, other: {} } })
    const more = [...first, ...weeks('b', '2027-03-01', 15)]
    const [later] = spreadCosts([insurance], more, [], TODAY)
    expect(later).toMatchObject({ weeks: 30, perWeek: { eur: 23.33, other: {} } })
    // Gedaan en gepland tellen allebei mee.
    expect(later!.weeksDone).toBe(10)
  })

  it('met een organisatie de werk- en trainingsweken van die organisatie; zonder alle weken op het water', () => {
    const trips = [
      ...weeks('sv', '2026-11-02', 3),
      week('yw', '2026-12-14', { organisation: 'yacht-week', type: 'skipper-charter' }),
      week('training', '2026-10-05', { kind: 'training', type: 'zelf-trainen' }),
      week('plezier', '2027-01-04', { kind: 'plezier', type: 'zelf-cruisen', organisation: undefined }),
      week('weg', '2026-11-30', { deletedAt: NOW }),
      week('ervoor', '2026-09-07'),
    ]
    expect(spreadWeeks({ org: 'sailing-virgins', from: '2026-10-01' }, trips, [], TODAY).map((w) => w.trip.id)).toEqual(['training', 'sv1', 'sv2', 'sv3'])
    // De week waarin betaald is telt mee, ook als de betaaldag midden in die week valt.
    expect(spreadWeeks({ org: 'sailing-virgins', from: '2026-10-07' }, trips, [], TODAY).map((w) => w.trip.id)).toEqual(['training', 'sv1', 'sv2', 'sv3'])
    expect(spreadWeeks({ org: 'sailing-virgins', from: '2026-10-12' }, trips, [], TODAY).map((w) => w.trip.id)).toEqual(['sv1', 'sv2', 'sv3'])
    expect(spreadWeeks({ from: '2026-10-01' }, trips, [], TODAY).map((w) => w.trip.id)).toEqual(['training', 'sv1', 'sv2', 'sv3', 'yw', 'plezier'])
    expect(spreadWeeks({ from: '2026-10-01', to: '2026-11-15' }, trips, [], TODAY).map((w) => w.trip.id)).toEqual(['training', 'sv1', 'sv2'])
  })

  it('een trip van twee weken telt als twee weken en krijgt een dubbel aandeel', () => {
    const trips = [week('kort', '2026-11-02'), { ...week('lang', '2026-11-16'), endDate: '2026-11-29' }]
    const cost = expense('vlucht', 300, { kind: 'kosten', category: 'vervoer', spread: { org: 'sailing-virgins', from: '2026-11-01', to: '2026-11-30' } })
    const costs = spreadCosts([cost], trips, [], TODAY)
    expect(costs[0]).toMatchObject({ weeks: 3, perWeek: { eur: 100, other: {} } })
    expect(tripTrueCost(trips[1]!, emptySum(), costs).shares[0]).toMatchObject({ weeks: 2, amount: { eur: 200, other: {} } })
  })

  it('eigenlijk resultaat: de verdeelde uitgave gaat eruit waar hij betaald is en komt per week terug; samen precies het bedrag', () => {
    const training = week('training', '2026-10-05', { kind: 'training', type: 'zelf-trainen' })
    const sv = weeks('sv', '2026-10-19', 4)
    const trips = [training, ...sv]
    const paid = expense('cursus', 2500, { tripId: 'training', spread: { org: 'sailing-virgins', from: '2026-10-06' } })
    const salary: Transaction = { id: 'salaris:sv1', date: '2026-10-25', kind: 'loon', amount: 1000, currency: 'EUR', source: 'sailing-virgins', tripId: 'sv1', status: 'ontvangen', updatedAt: NOW, deletedAt: null }
    const all = [paid, salary]
    const costs = spreadCosts(all, trips, [], TODAY)
    // De trainingsweek staat gewoon in de min; in het overzicht gaat de uitgave eruit en draagt hij zelf een vijfde.
    const trainingView = tripTrueCost(training, tripResult(training, all).result, costs)
    expect(tripResult(training, all).result.eur).toBe(-2500)
    expect(trainingView.trueResult.eur).toBe(-500)
    // Elke week bij Sailing Virgins, ook de trainingsweek: een vijfde.
    const firstView = tripTrueCost(sv[0]!, tripResult(sv[0]!, all).result, costs)
    expect(firstView.shares.map((s) => s.amount.eur)).toEqual([500])
    expect(firstView.trueResult.eur).toBe(500)
    // De som van alle eigenlijke resultaten is gelijk aan de som van de echte resultaten.
    const real = trips.reduce((n, trip) => n + tripResult(trip, all).result.eur, 0)
    const actual = trips.reduce((n, trip) => n + tripTrueCost(trip, tripResult(trip, all).result, costs).trueResult.eur, 0)
    expect(actual).toBeCloseTo(real, 2)
  })

  it('zonder koers: het aandeel staat in de eigen valuta, nooit omgerekend', () => {
    const cost = expense('verz', 600, { currency: 'USD', kind: 'kosten', spread: { from: '2026-11-01' } })
    const trips = weeks('w', '2026-11-02', 3)
    const view = tripTrueCost(trips[0]!, emptySum(), spreadCosts([cost], trips, [], TODAY))
    expect(view.shares[0]!.amount).toEqual({ eur: 0, other: { USD: 200 } })
    expect(view.trueResult).toEqual({ eur: 0, other: { USD: -200 } })
  })

  it('nooit bij een declaratie of een geboekte vaste last, of met een einddatum vóór het begin', () => {
    expect(canSpread({ kind: 'kosten', claimId: 'c1' })).toBe(false)
    expect(canSpread({ kind: 'kosten', fixedCostId: 'f1' })).toBe(false)
    expect(canSpread({ kind: 'fooi' })).toBe(false)
    expect(canSpread({ kind: 'investering' })).toBe(true)
    expect(validSpread({ from: '2026-10-01', to: '2026-09-30' })).toBe(false)
    expect(validSpread({ from: 'gisteren' })).toBe(false)
    const claim = expense('decl', 100, { claimId: 'c1', spread: { from: '2026-10-01' } })
    expect(spreadCosts([claim], weeks('w', '2026-11-02', 2), [], TODAY)).toEqual([])
  })
})

describe('potjes', () => {
  const pot = (id: string, extra: Partial<CostPot> = {}): CostPot => ({ id, name: `Neppotje ${id}`, category: 'training', spread: { org: 'sailing-virgins', from: '2026-10-01' }, ...extra })

  it('een potje telt al zijn uitgaven samen als één bedrag over de weken; de uitgaven tellen niet nog eens los', () => {
    const trips = [week('training', '2026-10-05', { kind: 'training', type: 'zelf-trainen' }), ...weeks('sv', '2026-10-19', 3)]
    const ym = pot('ym')
    const all = [
      expense('cursus', 2000, { tripId: 'training', potId: 'ym' }),
      expense('uber1', 40, { tripId: 'training', kind: 'kosten', category: 'vervoer', potId: 'ym' }),
      expense('uber2', 60, { tripId: 'training', kind: 'kosten', category: 'vervoer', potId: 'ym', date: '2026-10-07' }),
      // Een eigen verdeling naast het potje telt niet: het potje gaat voor.
      expense('uber3', 100, { tripId: 'training', kind: 'kosten', category: 'vervoer', potId: 'ym', spread: { from: '2026-10-01' } }),
    ]
    const costs = spreadCosts(all, trips, [], TODAY, [ym])
    expect(costs).toHaveLength(1)
    expect(costs[0]).toMatchObject({ key: 'pot:ym', category: 'training', weeks: 4, total: { eur: 2200, other: {} }, perWeek: { eur: 550, other: {} } })
    expect(costs[0]!.members.map((m) => m.id)).toEqual(['cursus', 'uber1', 'uber3', 'uber2'])
    // In de trainingsweek: het hele potje eruit, een kwart erbij.
    const view = tripTrueCost(trips[0]!, tripResult(trips[0]!, all).result, costs)
    expect(view.paidHere).toHaveLength(1)
    expect(view.paidHere[0]!.amount.eur).toBe(2200)
    expect(view.byCategory.map((g) => [g.category, g.sum.eur])).toEqual([['training', 550]])
    expect(view.trueResult.eur).toBe(-550)
    // Samen precies de echte resultaten.
    const real = trips.reduce((n, trip) => n + tripResult(trip, all).result.eur, 0)
    const actual = trips.reduce((n, trip) => n + tripTrueCost(trip, tripResult(trip, all).result, costs).trueResult.eur, 0)
    expect(actual).toBeCloseTo(real, 2)
  })

  it('per soort: training, reizen en transfers, uitrusting en overig apart; een leeg potje staat er ook', () => {
    const trips = weeks('sv', '2026-10-19', 2)
    const pots = [pot('nav', { category: 'uitrusting', spread: { from: '2026-10-01' } }), pot('leeg', { category: 'reizen' }), pot('ym')]
    const all = [expense('navionics', 100, { kind: 'investering', category: 'uitrusting', potId: 'nav' }), expense('cursus', 400, { potId: 'ym' }), expense('los', 50, { kind: 'kosten', category: 'overig', spread: { from: '2026-10-01' } })]
    const costs = spreadCosts(all, trips, [], TODAY, pots)
    expect(costs.map((c) => [c.key, c.category])).toEqual([
      ['pot:ym', 'training'],
      ['pot:leeg', 'reizen'],
      ['pot:nav', 'uitrusting'],
      ['los', 'overig'],
    ])
    const view = tripTrueCost(trips[0]!, emptySum(), costs)
    expect(view.byCategory.map((g) => [g.category, g.sum.eur])).toEqual([
      ['training', 200],
      ['uitrusting', 50],
      ['overig', 25],
    ])
  })

  it('een uitgave met een potje dat er niet (meer) is, telt zoals hij zelf is', () => {
    const trips = weeks('sv', '2026-10-19', 2)
    const all = [expense('a', 100, { potId: 'weg' }), expense('b', 100, { potId: 'weg', spread: { from: '2026-10-01' } })]
    expect(spreadCosts(all, trips, [], TODAY, []).map((c) => c.key)).toEqual(['b'])
  })

  it('ongeldige potjes in de instellingen tellen niet', () => {
    expect(potsOf({ costPots: [pot('ok'), { ...pot('x'), name: ' ' }, { ...pot('y'), spread: { from: 'nooit' } }, { ...pot('z'), category: 'raar' as never }] }).map((p) => p.id)).toEqual(['ok'])
    expect(potsOf({})).toEqual([])
  })
})

describe('opslaan', () => {
  let masterKey: CryptoKey
  let counter = 0
  beforeAll(async () => {
    masterKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  })
  async function device() {
    return Store.open(await openLogboekDb(`logboek-spread-${++counter}`), masterKey, new GithubClient('github_pat_SPREAD_0123456789abcdefghijklmnopqrstuvwxyz', new FakeGithub().fetch))
  }

  it('toevoegen met een verdeling, bewerken laat hem staan, null haalt hem weg; de uitgave blijft bij haar periode', async () => {
    const store = await device()
    const trips = [week('training', '2026-10-05', { kind: 'training', type: 'zelf-trainen' }), ...weeks('sv', '2026-10-19', 2)]
    await putMany(store, 'trips.json.enc', trips)
    const { result } = await uitgaveToevoegen(
      store,
      { kind: 'zonder', keep: 'training' },
      { date: '2026-10-06', kind: 'investering', amount: 2500, currency: 'EUR', category: 'opleiding', spread: { org: 'sailing-virgins', from: '2026-10-12' } },
      {},
    )
    expect(result).toMatchObject({ tripId: 'training', spread: { org: 'sailing-virgins', from: '2026-10-12' } })
    const saved = store.list('transactions.json.enc').find((x) => x.id === result.id)!
    await uitgaveBewerken(store, saved, { kind: 'zonder', keep: 'training' }, { date: saved.date, kind: 'investering', amount: 2400, currency: 'EUR', category: 'opleiding' })
    expect(store.list('transactions.json.enc').find((x) => x.id === result.id)).toMatchObject({ amount: 2400, tripId: 'training', spread: { org: 'sailing-virgins' } })
    const again = store.list('transactions.json.enc').find((x) => x.id === result.id)!
    await uitgaveBewerken(store, again, { kind: 'zonder', keep: 'training' }, { date: again.date, kind: 'investering', amount: 2400, currency: 'EUR', category: 'opleiding', spread: null })
    expect(store.list('transactions.json.enc').find((x) => x.id === result.id)!.spread).toBeUndefined()
  })

  it('een verdeling op een uitgave verandert niets aan de echte totalen', async () => {
    const store = await device()
    await put(store, 'trips.json.enc', week('sv1', '2026-10-19'))
    await put(store, 'transactions.json.enc', expense('vlucht', 900, { kind: 'kosten', category: 'vervoer', tripId: 'sv1', spread: { from: '2026-10-01' } }))
    expect(tripResult({ id: 'sv1' }, store.list('transactions.json.enc')).result.eur).toBe(-900)
  })

  it('potjes: een nieuw potje bij een uitgave, uitgaven erin en eruit, en verwijderen; alles met ongedaan maken', async () => {
    const store = await device()
    const trips = [week('training', '2026-10-05', { kind: 'training', type: 'zelf-trainen' }), ...weeks('sv', '2026-10-19', 2)]
    await putMany(store, 'trips.json.enc', trips)
    const ym: CostPot = { id: 'pot-ym', name: 'Nep Yachtmaster', category: 'training', spread: { org: 'sailing-virgins', from: '2026-10-01' } }
    const { result: course } = await uitgaveToevoegen(store, { kind: 'zonder', keep: 'training' }, { date: '2026-10-06', kind: 'investering', amount: 2000, currency: 'EUR', category: 'opleiding' }, {}, ym)
    expect(course.potId).toBe('pot-ym')
    expect(potsOf(currentSettings(store.list('settings.json.enc')))).toEqual([ym])
    // Een losse verdeelde Uber gaat in het potje: zijn eigen verdeling vervalt.
    const { result: uber } = await uitgaveToevoegen(store, { kind: 'zonder', keep: 'training' }, { date: '2026-10-07', kind: 'kosten', amount: 30, currency: 'EUR', category: 'vervoer', spread: { from: '2026-10-01' } }, {})
    const undoAdd = await potjeUitgaven(store, 'pot-ym', [uber.id], [])
    const inPot = store.list('transactions.json.enc').find((x) => x.id === uber.id)!
    expect(inPot.potId).toBe('pot-ym')
    expect(inPot.spread).toBeUndefined()
    await undoAdd()
    expect(store.list('transactions.json.enc').find((x) => x.id === uber.id)).toMatchObject({ spread: { from: '2026-10-01' } })
    expect(store.list('transactions.json.enc').find((x) => x.id === uber.id)!.potId).toBeUndefined()
    await potjeUitgaven(store, 'pot-ym', [uber.id], [])
    // Bewerken met een eigen verdeling haalt hem uit het potje.
    const saved = store.list('transactions.json.enc').find((x) => x.id === uber.id)!
    await uitgaveBewerken(store, saved, { kind: 'zonder', keep: 'training' }, { date: saved.date, kind: 'kosten', amount: 30, currency: 'EUR', category: 'vervoer', spread: { from: '2026-11-01' }, potId: null })
    expect(store.list('transactions.json.enc').find((x) => x.id === uber.id)).toMatchObject({ spread: { from: '2026-11-01' } })
    expect(store.list('transactions.json.enc').find((x) => x.id === uber.id)!.potId).toBeUndefined()
    // Potje wijzigen.
    await potjeOpslaan(store, { ...ym, name: 'Nep Yachtmaster Offshore', category: 'reizen' })
    expect(potsOf(currentSettings(store.list('settings.json.enc')))[0]).toMatchObject({ name: 'Nep Yachtmaster Offshore', category: 'reizen' })
    // Verwijderen: de uitgaven blijven, alleen niet meer in een potje; ongedaan maken zet alles terug.
    const undoDelete = await potjeVerwijderen(store, 'pot-ym')
    expect(potsOf(currentSettings(store.list('settings.json.enc')))).toEqual([])
    expect(store.list('transactions.json.enc').find((x) => x.id === course.id)).toMatchObject({ amount: 2000, tripId: 'training' })
    expect(store.list('transactions.json.enc').find((x) => x.id === course.id)!.potId).toBeUndefined()
    await undoDelete()
    expect(potsOf(currentSettings(store.list('settings.json.enc'))).map((p) => p.id)).toEqual(['pot-ym'])
    expect(store.list('transactions.json.enc').find((x) => x.id === course.id)!.potId).toBe('pot-ym')
  })
})
