import type { Tx } from '../domain/tx'
import { addDays, daysBetween } from '../basis/datum'
import { organisationOfTrip } from '../basis/organisatie'
import { alarmTrigger, escapeIcs, foldIcs, icsStamp } from './ics'
import { checkedItems, checklistsFor } from './checklists'
import { introDaysBefore } from './messages'
import type { DueItem } from './reminders'
import { tripKind } from './trip-kind'
import { newId, type Checklist, type Leg, type RhythmMark, type Settings, type Trip } from './types'

// Weekritme (Deze trip en Vandaag; december 2026, idee van Olivier): wat Olivier in elke werkweek doet, op de juiste
// dag, als één lijst om te volgen. De punten worden steeds uitgerekend uit de soort en de datums van de trip; er wordt
// alleen opgeslagen wat Olivier zelf doet (een andere dag, gedaan, overgeslagen, eigen punten), op de trip
// (`rhythm`, `rhythmOwn`). Zo verandert er niets zonder een tik (uitgangspunt 5), en verschuift een trip, dan
// verschuiven zijn punten mee.
//
// Vaste punten (bij werk met datums):
//   introductie      bericht       X dagen vóór de start (per organisatie, standaard 4)
//   check-in         checklist     startdag (als de lijst bij de soort trip hoort)
//   veiligheid       checklist     startdag (safety briefing)
//   boodschappen     checklist     startdag (elke week dezelfde basis)
//   evaluatie        punt          midden van de trip (alleen bij les geven)
//   examens          punt          drie dagen vóór het einde (eindigt zondag: donderdag; alleen bij les geven)
//   check-out        checklist     laatste dag
//   afsluiting       bericht       laatste dag

export type RhythmKey = 'introductie' | 'check-in' | 'veiligheid' | 'boodschappen' | 'evaluatie' | 'examens' | 'check-out' | 'afsluiting'

export type RhythmAction = { kind: 'bericht'; message: 'introductie' | 'afsluiting' } | { kind: 'checklist'; list: Checklist } | { kind: 'punt' }

export interface RhythmTask {
  /** Vaste sleutel (`introductie` …) of `eigen:<id>`. */
  key: string
  trip: Trip
  /** Titel van een eigen punt; de vaste punten krijgen hun titel in de taal van het scherm. */
  title?: string
  rhythmKey?: RhythmKey
  action: RhythmAction
  /** De dag uit het ritme (zonder eigen keuze). */
  plannedDate: string
  /** De dag waarop het punt staat (een andere dag als Olivier die koos). */
  date: string
  done: boolean
  skipped: boolean
  /** Na deze dag staat een open punt niet meer op Vandaag (een introductie na de start heeft geen zin meer). */
  until: string
  /** Afgevinkt van een checklist (bij een checklist). */
  progress?: { done: number; total: number }
}

const CHECKLIST_KEYS: Array<[RhythmKey, string]> = [
  ['check-in', 'seed-check-in'],
  ['veiligheid', 'seed-veiligheid'],
  ['boodschappen', 'seed-boodschappen'],
]

/** Een werktrip met datums: alleen daar hoort een weekritme bij. */
export function hasRhythm(trip: Trip, legs: readonly Leg[]): boolean {
  if (trip.deletedAt !== null || !trip.startDate || !trip.endDate || trip.endDate < trip.startDate) return false
  return tripKind(trip, legs).kind === 'werk'
}

/** De punten van één trip (zijn eigen punten, ook die vóór de start vallen), op volgorde van dag. */
export function tripRhythm(trip: Trip, legs: readonly Leg[], checklists: readonly Checklist[], settings: Pick<Settings, 'messageDefaults'>): RhythmTask[] {
  if (!hasRhythm(trip, legs)) return []
  const start = trip.startDate!
  const end = trip.endDate!
  const type = tripKind(trip, legs).type
  const lists = checklistsFor(checklists, type)
  const marks = trip.rhythm ?? {}
  const teaching = type === 'training-geven'
  const length = daysBetween(start, end)
  const out: RhythmTask[] = []
  const add = (key: string, action: RhythmAction, planned: string, until: string, extra: Partial<RhythmTask> = {}) => {
    const mark: RhythmMark = marks[key] ?? {}
    const date = mark.date && /^\d{4}-\d{2}-\d{2}$/.test(mark.date) ? mark.date : planned
    let done = !!mark.done
    let skipped = !!mark.skipped && !done
    let progress: RhythmTask['progress']
    if (action.kind === 'bericht') {
      const sent = trip.messages?.[action.message]
      done = sent?.status === 'verstuurd'
      skipped = sent?.status === 'niet-nodig'
    }
    if (action.kind === 'checklist') {
      const ticked = checkedItems(trip, action.list).size
      progress = { done: ticked, total: action.list.items.length }
      if (progress.total > 0 && ticked === progress.total) done = true
    }
    out.push({ key, trip, action, plannedDate: planned, date, done, skipped: skipped && !done, until: date > until ? date : until, ...(progress ? { progress } : {}), ...extra })
  }
  const intro = addDays(start, -introDaysBefore(settings, organisationOfTrip(trip)))
  add('introductie', { kind: 'bericht', message: 'introductie' }, intro, start, { rhythmKey: 'introductie' })
  for (const [key, id] of CHECKLIST_KEYS) {
    const list = lists.find((l) => l.id === id)
    if (list) add(key, { kind: 'checklist', list }, start, end, { rhythmKey: key })
  }
  if (teaching && length >= 2) add('evaluatie', { kind: 'punt' }, addDays(start, Math.floor(length / 2)), end, { rhythmKey: 'evaluatie' })
  if (teaching && length >= 3) add('examens', { kind: 'punt' }, addDays(end, -3), end, { rhythmKey: 'examens' })
  const out1 = lists.find((l) => l.id === 'seed-check-out')
  if (out1) add('check-out', { kind: 'checklist', list: out1 }, end, end, { rhythmKey: 'check-out' })
  add('afsluiting', { kind: 'bericht', message: 'afsluiting' }, end, addDays(end, 2), { rhythmKey: 'afsluiting' })
  for (const own of trip.rhythmOwn ?? []) {
    if (!own?.id || !own.title || !/^\d{4}-\d{2}-\d{2}$/.test(own.date)) continue
    add(`eigen:${own.id}`, { kind: 'punt' }, own.date, own.date > end ? own.date : end, { title: own.title })
  }
  return sortTasks(out)
}

const ORDER: string[] = ['introductie', 'check-in', 'veiligheid', 'boodschappen', 'evaluatie', 'examens', 'check-out', 'afsluiting']

function sortTasks(tasks: RhythmTask[]): RhythmTask[] {
  const rank = (t: RhythmTask) => (t.rhythmKey ? ORDER.indexOf(t.rhythmKey) : ORDER.length)
  return tasks.sort((a, b) => a.date.localeCompare(b.date) || (a.trip.startDate ?? '').localeCompare(b.trip.startDate ?? '') || rank(a) - rank(b))
}

/** Alle punten van alle werktrips. */
export function allRhythm(trips: readonly Trip[], legs: readonly Leg[], checklists: readonly Checklist[], settings: Pick<Settings, 'messageDefaults'>): RhythmTask[] {
  return sortTasks(trips.flatMap((trip) => tripRhythm(trip, legs, checklists, settings)))
}

/**
 * Het weekritme op de pagina van een trip: zijn eigen punten, plus punten van andere trips die in deze trip vallen (de
 * introductie van de volgende week staat zo al in de lopende week).
 */
export function rhythmForTrip(trip: Trip, all: readonly RhythmTask[]): RhythmTask[] {
  if (!trip.startDate || !trip.endDate) return all.filter((t) => t.trip.id === trip.id)
  return all.filter((t) => t.trip.id === trip.id || (t.date >= trip.startDate! && t.date <= trip.endDate!))
}

/** Vandaag: open punten op of vóór vandaag die nog zin hebben (niet gedaan, niet overgeslagen, niet voorbij). */
export function rhythmToday(all: readonly RhythmTask[], today: string): RhythmTask[] {
  return all.filter((t) => !t.done && !t.skipped && t.date <= today && today <= t.until)
}

/**
 * Bij de termijnen (Meer → Termijnen en de stip in de agenda): open punten van de komende twee weken, en open punten
 * die te laat zijn maar nog zin hebben.
 */
export function rhythmDueItems(all: readonly RhythmTask[], today: string, title: (task: RhythmTask) => string): DueItem[] {
  const horizon = addDays(today, 14)
  return all
    .filter((t) => !t.done && !t.skipped && t.date <= horizon && today <= t.until)
    .map((t) => ({ id: `ritme:${t.trip.id}:${t.key}`, title: title(t), date: t.date, kind: 'deadline' as const, source: 'ritme' as const }))
}

// ── Schrijven (alleen via opdrachten in src/domain/weekritme.ts) ──────────────────────────────────────────────────

function liveTrip(tx: Tx, id: string): Trip {
  const trip = tx.list('trips.json.enc').find((t) => t.id === id)
  if (!trip) throw new Error('trip-weg')
  return trip
}

async function putMark(tx: Tx, tripId: string, key: string, change: (mark: RhythmMark) => RhythmMark): Promise<void> {
  const trip = liveTrip(tx, tripId)
  const marks = { ...(trip.rhythm ?? {}) }
  const next = change({ ...(marks[key] ?? {}) })
  const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as RhythmMark
  if (Object.keys(clean).length === 0) delete marks[key]
  else marks[key] = clean
  await tx.put('trips.json.enc', { ...trip, rhythm: marks, updatedAt: tx.now })
}

/** Gedaan of weer open (bij een bericht: zie markMessage; dit is voor punten en checklists). */
export function setRhythmDone(tx: Tx, tripId: string, key: string, done: string | null): Promise<void> {
  return putMark(tx, tripId, key, (m) => ({ ...m, done: done ?? undefined, skipped: done ? undefined : m.skipped }))
}

/** Overslaan of weer meedoen. */
export function setRhythmSkipped(tx: Tx, tripId: string, key: string, skipped: string | null): Promise<void> {
  return putMark(tx, tripId, key, (m) => ({ ...m, skipped: skipped ?? undefined, done: skipped ? undefined : m.done }))
}

/** Een andere dag kiezen; null of de dag uit het ritme = terug naar het ritme. Een eigen punt krijgt zelf die dag. */
export async function moveRhythm(tx: Tx, tripId: string, key: string, date: string | null, planned: string): Promise<void> {
  if (key.startsWith('eigen:')) {
    const trip = liveTrip(tx, tripId)
    const id = key.slice(6)
    if (!date) return
    await tx.put('trips.json.enc', { ...trip, rhythmOwn: (trip.rhythmOwn ?? []).map((o) => (o.id === id ? { ...o, date } : o)), updatedAt: tx.now })
    return
  }
  await putMark(tx, tripId, key, (m) => ({ ...m, date: date && date !== planned ? date : undefined }))
}

/** Een eigen punt toevoegen aan het weekritme van een trip. */
export async function addRhythmOwn(tx: Tx, tripId: string, title: string, date: string): Promise<string> {
  const trip = liveTrip(tx, tripId)
  const id = newId()
  const clean = title.replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!clean || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('ongeldig-punt')
  await tx.put('trips.json.enc', { ...trip, rhythmOwn: [...(trip.rhythmOwn ?? []), { id, title: clean, date }], updatedAt: tx.now })
  return id
}

/** Een eigen punt weghalen (met zijn vinkje). */
export async function removeRhythmOwn(tx: Tx, tripId: string, id: string): Promise<void> {
  const trip = liveTrip(tx, tripId)
  const marks = { ...(trip.rhythm ?? {}) }
  delete marks[`eigen:${id}`]
  await tx.put('trips.json.enc', { ...trip, rhythmOwn: (trip.rhythmOwn ?? []).filter((o) => o.id !== id), rhythm: marks, updatedAt: tx.now })
}

// ── Agenda ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Agenda-bestand met de open punten (een hele dag per punt, herinnering om 9:00 op de dag zelf). Vaste UID per trip en
 * punt, zodat opnieuw toevoegen in een agenda die dat ondersteunt het punt bijwerkt. De link opent Deze trip.
 */
export function rhythmIcs(tasks: readonly RhythmTask[], title: (task: RhythmTask) => string, link: string, now: Date = new Date()): string {
  const stamp = icsStamp(now)
  const compact = (d: string) => d.replaceAll('-', '')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Logboek//Weekritme//NL', 'CALSCALE:GREGORIAN']
  for (const task of tasks) {
    if (task.done || task.skipped) continue
    lines.push(
      'BEGIN:VEVENT',
      `UID:ritme-${task.trip.id}-${task.key.replace(':', '-')}@logboek`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(task.date)}`,
      `DTEND;VALUE=DATE:${compact(addDays(task.date, 1))}`,
      `SUMMARY:${escapeIcs(title(task))}`,
      `DESCRIPTION:${escapeIcs(link)}`,
      `URL:${link}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcs(title(task))}`,
      `TRIGGER:${alarmTrigger(0)}`,
      'END:VALARM',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldIcs).join('\r\n') + '\r\n'
}
