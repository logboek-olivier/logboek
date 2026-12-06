import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { addClaim } from '../src/model/claims'
import { salaryOf, salaryState } from '../src/domain/geldmodel'
import { positionAt } from '../src/model/position'
import { salaryQuestions, tripEnd } from '../src/model/salary'
import { startWeek, type WeekInput } from '../src/model/weeks'
import type { Transaction, Trip } from '../src/model/types'
import { GithubClient } from '../src/storage/github'
import { openLogboekDb } from '../src/storage/idb'
import { Store } from '../src/storage/store'
import { FakeGithub } from './helpers/fake-github'
import { inTx, put, putMany } from './helpers/schrijf'
import { declaratieTerugbetaald, salarisOntvangen, uitbetalingInvoeren } from '../src/domain/geld'
import { instellingenOpslaan } from '../src/domain/instellingen'
import { organisatieBeantwoorden, periodeBewerken } from '../src/domain/trips'

// Fundering: geld nooit dubbel. Een tweede tik, twee apparaten of de app die sluit tussen twee schrijfacties mogen een
// salaris, uitbetaling of terugbetaling nooit twee keer boeken, en wat al betaald is, telt niet meer als te ontvangen.
// Verzonnen data.

const T0 = '2026-01-01T00:00:00.000Z'
let masterKey: CryptoKey
let counter = 0

beforeAll(async () => {
  masterKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
})

async function store(github = new FakeGithub()): Promise<Store> {
  return Store.open(await openLogboekDb(`logboek-geld-dubbel-${++counter}`), masterKey, new GithubClient('github_pat_DUBBEL_0123456789abcdefghijklmnopqrstuvwxy', github.fetch))
}

const trip = (id: string): Trip => ({
  id,
  name: `Nepweek ${id}`,
  organisation: 'sailing-virgins',
  startDate: '2026-10-01',
  endDate: '2026-10-07',
  updatedAt: T0,
  deletedAt: null,
})
/** Het salaris van een trip: één loon-transactie met een status (src/domain/geldmodel.ts). */
const salary = (tripId: string, amount = 1000): Transaction => ({
  id: `salaris:${tripId}`,
  date: '2026-10-07',
  kind: 'loon',
  amount,
  currency: 'EUR',
  source: 'sailing-virgins',
  tripId,
  status: 'verwacht', late: true,
  updatedAt: T0,
  deletedAt: null,
})
const weekInput = (startDate: string, dayCount: number): WeekInput => ({
  name: 'Nepweek SV',
  type: 'training-geven',
  startDate,
  dayCount,
  boat: 'Nepboot',
  boatModel: '',
  boatLengthFt: null,
  base: '',
  charter: '',
  area: 'BVI',
  organisation: 'sailing-virgins',
  participants: [],
  note: '',
})
const loon = (s: Store) => s.list('transactions.json.enc').filter((tx) => tx.kind === 'loon')
const position = (s: Store, date: string) =>
  positionAt({ accounts: [], balances: [], trips: s.list('trips.json.enc'), legs: [], transactions: s.list('transactions.json.enc'), rates: null, claims: s.list('claims.json.enc') }, date)

describe('salaris en uitbetaling', () => {
  it('twee keer tegelijk "salaris ontvangen" boekt één inkomen', async () => {
    const s = await store()
    await put(s, 'trips.json.enc', trip('a'))
    await put(s, 'transactions.json.enc', salary('a'))
    await Promise.all([salarisOntvangen(s, 'a', '2026-10-10', { amount: 950, currency: 'EUR' }), salarisOntvangen(s, 'a', '2026-10-10', { amount: 950, currency: 'EUR' })])
    expect(loon(s)).toHaveLength(1)
    // Ontvangen telt op de laatste dag van de tocht, samen met de fooi (december 2026).
    expect(loon(s)[0]).toMatchObject({ amount: 950, status: 'ontvangen', date: '2026-10-07' })
  })

  it('twee keer tegelijk dezelfde uitbetaling invoeren boekt per trip één inkomen', async () => {
    const s = await store()
    await putMany(s, 'trips.json.enc', [trip('a'), trip('b')])
    await putMany(s, 'transactions.json.enc', [salary('a'), salary('b')])
    const trips = s.list('trips.json.enc')
    const payout = { org: 'sailing-virgins' as const, amount: 2000, currency: 'EUR' as const, date: '2026-11-01' }
    await Promise.all([uitbetalingInvoeren(s, payout, trips, null), uitbetalingInvoeren(s, payout, trips, null)])
    expect(loon(s).map((tx) => tx.tripId).sort()).toEqual(['a', 'b'])
    expect(loon(s).every((tx) => tx.status === 'ontvangen')).toBe(true)
    expect(loon(s).reduce((n, tx) => n + tx.amount, 0)).toBe(2000)
  })

  it('op twee apparaten ontvangen (zonder sync ertussen) geeft na de sync één inkomen', async () => {
    const github = new FakeGithub()
    const laptop = await store(github)
    const phone = await store(github)
    await put(laptop, 'trips.json.enc', trip('a'))
    await put(laptop, 'transactions.json.enc', salary('a'))
    await laptop.sync()
    await phone.sync()
    await salarisOntvangen(laptop, 'a', '2026-10-10')
    await salarisOntvangen(phone, 'a', '2026-10-11')
    await laptop.sync()
    await phone.sync()
    await laptop.sync()
    expect(loon(laptop)).toHaveLength(1)
    expect(loon(phone)).toHaveLength(1)
  })

  it('een loon zonder status (van vóór de status) is ontvangen: niet opnieuw vragen of boeken, niet te ontvangen', async () => {
    const s = await store()
    await put(s, 'trips.json.enc', trip('a'))
    // Een met de hand ingevoerd inkomen van soort loon bij de trip, zonder status: dat was al echt geld.
    const income: Transaction = { id: 'loon-1', date: '2026-10-10', kind: 'loon', amount: 1000, currency: 'EUR', amountEur: 1000, source: 'sailing-virgins', tripId: 'a', updatedAt: T0, deletedAt: null }
    await put(s, 'transactions.json.enc', income)
    expect(salaryQuestions(s.list('trips.json.enc'), [], '2026-10-12', s.list('transactions.json.enc'))).toHaveLength(0)
    expect(position(s, '2026-10-12').totals.receivable.eur).toBe(0)
    await salarisOntvangen(s, 'a', '2026-10-12')
    expect(loon(s)).toHaveLength(1)
    expect(loon(s)[0]).toMatchObject({ id: 'loon-1', amount: 1000 })
  })
})

describe('terugbetaling van een declaratie', () => {
  it('twee keer tegelijk terugbetaald boekt één inkomen', async () => {
    const s = await store()
    const claim = await inTx(s, addClaim, { date: '2026-10-03', tripId: null, note: '', amount: 20, currency: 'EUR' }, null)
    await Promise.all([declaratieTerugbetaald(s, claim, { date: '2026-10-09', amount: 20, currency: 'EUR' }), declaratieTerugbetaald(s, claim, { date: '2026-10-09', amount: 20, currency: 'EUR' })])
    expect(s.list('transactions.json.enc').filter((tx) => tx.kind === 'terugbetaling')).toHaveLength(1)
  })

  it('app gesloten na het inkomen maar vóór de status: niet meer te ontvangen, en opnieuw invoeren boekt niets dubbel', async () => {
    const s = await store()
    const claim = await inTx(s, addClaim, { date: '2026-10-03', tripId: null, note: '', amount: 20, currency: 'EUR' }, null)
    // Nagebootst: het inkomen staat er, de declaratie zelf kwam niet meer op het apparaat (de app sloot ertussen).
    await put(s, 'transactions.json.enc', { id: 'tb-1', date: '2026-10-09', kind: 'terugbetaling', amount: 20, currency: 'EUR', amountEur: 20, source: 'overig', claimId: claim.id, updatedAt: new Date().toISOString(), deletedAt: null })
    expect(s.list('claims.json.enc')[0]!.status).toBe('open')
    expect(position(s, '2026-10-10').totals.receivable.eur).toBe(0)
    await declaratieTerugbetaald(s, s.list('claims.json.enc')[0]!, { date: '2026-10-09', amount: 20, currency: 'EUR' })
    expect(s.list('transactions.json.enc').filter((tx) => tx.kind === 'terugbetaling')).toHaveLength(1)
    expect(s.list('claims.json.enc')[0]!.status).toBe('terugbetaald')
  })
})

describe('voorbije trips krijgen nooit vanzelf een salaris', () => {
  it('"Hoort bij Sailing Virgins?" of een oude trip bewerken geeft een voorbije trip geen standaardsalaris; een komende trip wel', async () => {
    const s = await store()
    await instellingenOpslaan(s, { salaryDefaults: { 'sailing-virgins': { amount: 1200, currency: 'EUR' } } })
    const old: Trip = { id: 'oud', name: 'SV BVI', updatedAt: T0, deletedAt: null }
    await put(s, 'trips.json.enc', old)
    await put(s, 'legs.json.enc', { id: 'l1', tripId: 'oud', date: '2025-03-01', fromPlace: 'Nep', fromCountry: '', toPlace: 'Nep', toCountry: '', role: 'instructeur', boat: 'Nepboot', nmInland: 0, nmSea: 10, nmTidal: 0, nightHours: 0, dateEstimated: false, source: 'import', updatedAt: T0, deletedAt: null })
    await organisatieBeantwoorden(s, old, 'sailing-virgins', true)
    expect(s.list('trips.json.enc').find((t) => t.id === 'oud')).toMatchObject({ organisation: 'sailing-virgins' })
    expect(salaryOf('oud', s.list('transactions.json.enc'))).toBeUndefined()
    // Een oude trip met eigen datums bewerken (alleen de boot): geen salaris erbij.
    const past = await inTx(s, startWeek, weekInput('2025-06-01', 7), 'nl', '2026-10-30')
    expect(salaryOf(past.id, s.list('transactions.json.enc'))).toBeUndefined()
    await periodeBewerken(s, s.list('trips.json.enc').find((t) => t.id === past.id)!, { ...weekInput('2025-06-01', 7), boat: 'Andere nepboot' }, 'nl')
    expect(salaryOf(past.id, s.list('transactions.json.enc'))).toBeUndefined()
    expect(salaryQuestions(s.list('trips.json.enc'), s.list('legs.json.enc'), '2026-10-30', s.list('transactions.json.enc'))).toHaveLength(0)
    // Een komende trip krijgt het standaardbedrag wel, als verwacht salaris.
    const next = await inTx(s, startWeek, weekInput('2099-01-01', 7), 'nl', '2026-10-30')
    expect(salaryOf(next.id, s.list('transactions.json.enc'))).toMatchObject({ kind: 'loon', amount: 1200, currency: 'EUR', status: 'verwacht' })
  })
})

describe('een trip die de dagen volgt, is pas na drie dagen voorbij (ook voor het salaris)', () => {
  it('de dag na de laatste gelogde dag: niet vragen en niet te ontvangen; na drie dagen wel', async () => {
    const s = await store()
    const t: Trip = { ...trip('d'), startDate: '2026-10-20', endDate: '2026-10-22', datesFromDays: true }
    await put(s, 'trips.json.enc', t)
    await put(s, 'transactions.json.enc', { ...salary('d'), date: '2026-10-22' })
    const legs = s.list('legs.json.enc')
    const txs = s.list('transactions.json.enc')
    const sal = salaryOf('d', txs)!
    expect(salaryQuestions([t], legs, '2026-10-23', txs)).toHaveLength(0)
    expect(salaryState(sal, t, tripEnd(t, legs), '2026-10-23')).toBe('verwacht')
    expect(position(s, '2026-10-23').totals.receivable.eur).toBe(0)
    expect(salaryQuestions([t], legs, '2026-10-26', txs).map((x) => x.trip.id)).toEqual(['d'])
    expect(salaryState(sal, t, tripEnd(t, legs), '2026-10-26')).toBe('te-ontvangen')
    expect(position(s, '2026-10-26').totals.receivable.eur).toBe(1000)
  })
})
