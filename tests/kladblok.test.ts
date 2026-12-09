import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { notitieOpslaan, notitieVerwijderen } from '../src/domain/kladblok'
import { cleanNoteText, liveNotes, NOTE_MAX, notesAsText } from '../src/model/notes'
import type { Note, Trip } from '../src/model/types'
import { GithubClient } from '../src/storage/github'
import { openLogboekDb } from '../src/storage/idb'
import { Store } from '../src/storage/store'
import { FakeGithub } from './helpers/fake-github'
import { put } from './helpers/schrijf'

// Kladblok (src/model/notes.ts, Meer → Kladblok): notities opslaan met de trip van hun datum, bewerken, verwijderen met
// ongedaan maken, en alles als platte tekst kopiëren. Alle tekst is verzonnen.

const T = '2026-12-01T10:00:00.000Z'
const TOKEN = 'github_pat_KLADBLOK_0123456789abcdefghijklmnopqrstuvwxyz'
let masterKey: CryptoKey
let counter = 0
beforeAll(async () => {
  masterKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
})

async function device() {
  return Store.open(await openLogboekDb(`logboek-kladblok-${++counter}`), masterKey, new GithubClient(TOKEN, new FakeGithub().fetch))
}

const trip: Trip = { id: 'kb-trip', name: 'Nepweek kladblok', startDate: '2026-12-06', endDate: '2026-12-12', updatedAt: T, deletedAt: null }

describe('kladblok', () => {
  it('slaat een notitie op met de trip van haar datum, en zonder trip buiten een trip', async () => {
    const store = await device()
    await put(store, 'trips.json.enc', trip)
    const { result: inTrip } = await notitieOpslaan(store, null, { date: '2026-12-08', text: '  Nepgedachte op zee.  ' })
    const { result: ashore } = await notitieOpslaan(store, null, { date: '2026-12-20', text: 'Nepgedachte thuis.' })
    expect(inTrip).toMatchObject({ date: '2026-12-08', text: 'Nepgedachte op zee.', tripId: 'kb-trip' })
    expect(ashore?.tripId).toBeUndefined()
    expect(liveNotes(store.list('notes.json.enc')).map((n) => n.id)).toEqual([ashore!.id, inTrip!.id])
  })

  it('slaat geen lege notitie op', async () => {
    const store = await device()
    const { result } = await notitieOpslaan(store, null, { date: '2026-12-08', text: ' \n  ' })
    expect(result).toBeNull()
    expect(store.list('notes.json.enc')).toHaveLength(0)
  })

  it('bewerken houdt de trip, een andere datum kiest de trip van die datum; velden van een nieuwere versie blijven', async () => {
    const store = await device()
    await put(store, 'trips.json.enc', trip)
    const newer = { id: 'kb-n', date: '2026-12-07', text: 'Oud', tripId: 'kb-trip', extra: 'nieuwere versie', updatedAt: T, deletedAt: null } as Note
    await put(store, 'notes.json.enc', newer)
    await notitieOpslaan(store, 'kb-n', { date: '2026-12-07', text: 'Nieuw' })
    expect(store.list('notes.json.enc')[0]).toMatchObject({ text: 'Nieuw', tripId: 'kb-trip', extra: 'nieuwere versie' })
    await notitieOpslaan(store, 'kb-n', { date: '2026-12-25', text: 'Nieuw' })
    expect(store.list('notes.json.enc')[0]!.tripId).toBeUndefined()
  })

  it('verwijderen en ongedaan maken', async () => {
    const store = await device()
    const { result } = await notitieOpslaan(store, null, { date: '2026-12-08', text: 'Weg' })
    const undo = await notitieVerwijderen(store, result!)
    expect(liveNotes(store.list('notes.json.enc'))).toHaveLength(0)
    await undo()
    expect(liveNotes(store.list('notes.json.enc')).map((n) => n.text)).toEqual(['Weg'])
  })

  it('kopieert alles als platte tekst, oudste eerst, met datum en trip', () => {
    const notes: Note[] = [
      { id: 'b', date: '2026-12-09', text: 'Tweede', updatedAt: T, deletedAt: null },
      { id: 'a', date: '2026-12-08', text: 'Eerste\nregel twee', tripId: 'kb-trip', updatedAt: T, deletedAt: null },
    ]
    const text = notesAsText(liveNotes(notes), [trip])
    expect(text.indexOf('Eerste')).toBeLessThan(text.indexOf('Tweede'))
    expect(text).toContain('Nepweek kladblok\nEerste\nregel twee')
  })

  it('kapt te lange tekst af en maakt regeleinden gelijk', () => {
    expect(cleanNoteText('a  \r\nb')).toBe('a\nb')
    expect(cleanNoteText('x'.repeat(NOTE_MAX + 5))).toHaveLength(NOTE_MAX)
  })
})
