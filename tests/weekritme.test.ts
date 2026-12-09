import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { berichtMarkeren } from '../src/domain/berichten'
import { ritmeAfvinken, ritmeOverslaan, ritmePuntToevoegen, ritmePuntVerwijderen, ritmeVerplaatsen } from '../src/domain/weekritme'
import { effectiveChecklists } from '../src/model/checklists'
import type { Trip } from '../src/model/types'
import { allRhythm, rhythmDueItems, rhythmForTrip, rhythmIcs, rhythmToday, tripRhythm } from '../src/model/weekritme'
import { GithubClient } from '../src/storage/github'
import { openLogboekDb } from '../src/storage/idb'
import { Store } from '../src/storage/store'
import { FakeGithub } from './helpers/fake-github'
import { put } from './helpers/schrijf'

// Weekritme (src/model/weekritme.ts): de vaste punten van een werkweek op de juiste dag, de introductie van de volgende
// week in de lopende week, verplaatsen, overslaan, eigen punten, Vandaag, de termijnen en het agenda-bestand.
// Alle trips zijn verzonnen.

const T = '2026-12-01T10:00:00.000Z'
const TOKEN = 'github_pat_WEEKRITME_0123456789abcdefghijklmnopqrstuvwxy'
const lists = effectiveChecklists([])
// Zondag 13 tot en met zondag 20 december 2026: les geven.
const les: Trip = { id: 'wr-les', name: 'Nep SV week', kind: 'werk', type: 'training-geven', organisation: 'sailing-virgins', startDate: '2026-12-13', endDate: '2026-12-20', updatedAt: T, deletedAt: null }
// De volgende week begint zondag 20 december: de introductie valt op woensdag 16 december.
const next: Trip = { id: 'wr-next', name: 'Nep SV week 2', kind: 'werk', type: 'training-geven', organisation: 'sailing-virgins', startDate: '2026-12-20', endDate: '2026-12-27', updatedAt: T, deletedAt: null }
const plezier: Trip = { id: 'wr-plezier', name: 'Nep vrienden', kind: 'plezier', type: 'zelf-cruisen', startDate: '2026-12-01', endDate: '2026-12-05', updatedAt: T, deletedAt: null }

let masterKey: CryptoKey
let counter = 0
beforeAll(async () => {
  masterKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
})
async function device() {
  return Store.open(await openLogboekDb(`logboek-weekritme-${++counter}`), masterKey, new GithubClient(TOKEN, new FakeGithub().fetch))
}
const keys = (trip: Trip) => tripRhythm(trip, [], lists, {}).map((x) => `${x.date} ${x.key}`)

describe('weekritme', () => {
  it('zet de vaste punten van een lesweek op de juiste dag', () => {
    expect(keys(les)).toEqual([
      '2026-12-09 introductie',
      '2026-12-13 check-in',
      '2026-12-13 veiligheid',
      '2026-12-13 boodschappen',
      '2026-12-16 evaluatie',
      '2026-12-17 examens',
      '2026-12-20 check-out',
      '2026-12-20 afsluiting',
    ])
  })

  it('geen evaluatie en examens bij een skipper charter, geen ritme bij plezier', () => {
    const charter: Trip = { ...les, id: 'wr-charter', type: 'skipper-charter', organisation: 'yacht-week' }
    expect(keys(charter).some((k) => k.includes('examens') || k.includes('evaluatie'))).toBe(false)
    expect(keys(charter)).toContain('2026-12-13 check-in')
    expect(keys(plezier)).toEqual([])
  })

  it('dagen vooraf voor de introductie volgen de organisatie', () => {
    const tasks = tripRhythm(les, [], lists, { messageDefaults: { 'sailing-virgins': { introDaysBefore: 2 } } })
    expect(tasks.find((x) => x.key === 'introductie')!.date).toBe('2026-12-11')
  })

  it('de introductie van de volgende week staat in de lopende week', () => {
    const all = allRhythm([les, next], [], lists, {})
    const mine = rhythmForTrip(les, all)
    expect(mine.some((x) => x.trip.id === 'wr-next' && x.key === 'introductie' && x.date === '2026-12-16')).toBe(true)
    // De afsluiting en check-in van de volgende week op zondag 20 december vallen ook in deze trip (de wisseldag).
    expect(mine.filter((x) => x.trip.id === 'wr-next').map((x) => x.key)).toContain('check-in')
  })

  it('Vandaag: open punten van vandaag en eerder die nog zin hebben', () => {
    const all = allRhythm([les, next], [], lists, {})
    expect(rhythmToday(all, '2026-12-16').map((x) => `${x.trip.id} ${x.key}`)).toEqual([
      'wr-les check-in',
      'wr-les veiligheid',
      'wr-les boodschappen',
      'wr-les evaluatie',
      'wr-next introductie',
    ])
    // De introductie van deze week heeft na de start geen zin meer.
    expect(rhythmToday(all, '2026-12-16').some((x) => x.trip.id === 'wr-les' && x.key === 'introductie')).toBe(false)
  })

  it('termijnen: open punten van de komende twee weken', () => {
    const all = allRhythm([les], [], lists, {})
    const items = rhythmDueItems(all, '2026-12-01', (x) => x.key)
    expect(items.map((i) => i.title)).toEqual(['introductie', 'check-in', 'veiligheid', 'boodschappen'])
    expect(items.every((i) => i.source === 'ritme' && i.kind === 'deadline')).toBe(true)
  })

  it('verplaatsen, terug naar het ritme, afvinken, overslaan en een bericht als verstuurd', async () => {
    const store = await device()
    await put(store, 'trips.json.enc', les)
    const now = () => tripRhythm(store.list('trips.json.enc')[0]!, [], lists, {})
    await ritmeVerplaatsen(store, les.id, 'examens', '2026-12-18', '2026-12-17')
    expect(now().find((x) => x.key === 'examens')).toMatchObject({ date: '2026-12-18', plannedDate: '2026-12-17' })
    await ritmeVerplaatsen(store, les.id, 'examens', null, '2026-12-17')
    expect(store.list('trips.json.enc')[0]!.rhythm).toEqual({})
    const undo = await ritmeAfvinken(store, les.id, 'evaluatie', '2026-12-16')
    expect(now().find((x) => x.key === 'evaluatie')!.done).toBe(true)
    await undo()
    expect(now().find((x) => x.key === 'evaluatie')!.done).toBe(false)
    await ritmeOverslaan(store, les.id, 'boodschappen', '2026-12-13')
    expect(now().find((x) => x.key === 'boodschappen')!.skipped).toBe(true)
    await berichtMarkeren(store, les.id, 'introductie', 'verstuurd', '2026-12-09')
    expect(now().find((x) => x.key === 'introductie')!.done).toBe(true)
    await berichtMarkeren(store, les.id, 'afsluiting', 'niet-nodig', '2026-12-20')
    expect(now().find((x) => x.key === 'afsluiting')!.skipped).toBe(true)
  })

  it('een checklist die helemaal is afgevinkt, is gedaan', () => {
    const checkIn = lists.find((l) => l.id === 'seed-check-in')!
    const trip: Trip = { ...les, checks: { 'seed-check-in': checkIn.items.map((i) => i.id) } }
    const task = tripRhythm(trip, [], lists, {}).find((x) => x.key === 'check-in')!
    expect(task.done).toBe(true)
    expect(task.progress).toEqual({ done: checkIn.items.length, total: checkIn.items.length })
  })

  it('eigen punten toevoegen, verplaatsen en verwijderen met ongedaan maken', async () => {
    const store = await device()
    await put(store, 'trips.json.enc', les)
    const { result: id } = await ritmePuntToevoegen(store, les.id, '  Nep  marina bellen ', '2026-12-15')
    const own = () => tripRhythm(store.list('trips.json.enc')[0]!, [], lists, {}).find((x) => x.key === `eigen:${id}`)
    expect(own()).toMatchObject({ title: 'Nep marina bellen', date: '2026-12-15' })
    await ritmeVerplaatsen(store, les.id, `eigen:${id}`, '2026-12-16', '2026-12-15')
    expect(own()!.date).toBe('2026-12-16')
    const undo = await ritmePuntVerwijderen(store, les.id, id)
    expect(own()).toBeUndefined()
    await undo()
    expect(own()!.date).toBe('2026-12-16')
  })

  it('verschuift de trip, dan verschuiven de punten mee (niets opgeslagen)', () => {
    const moved: Trip = { ...les, startDate: '2026-12-14', endDate: '2026-12-21' }
    expect(tripRhythm(moved, [], lists, {}).find((x) => x.key === 'examens')!.date).toBe('2026-12-18')
  })

  it('agenda-bestand: één afspraak per open punt met een herinnering op de dag', () => {
    const tasks = tripRhythm(les, [], lists, {})
    const ics = rhythmIcs(tasks, (x) => x.key, 'https://example.invalid/?weekritme', new Date('2026-12-01T00:00:00Z'))
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(tasks.length)
    expect(ics).toContain('UID:ritme-wr-les-examens@logboek')
    expect(ics).toContain('DTSTART;VALUE=DATE:20261217')
    expect(ics).toContain('TRIGGER:PT9H')
  })
})
