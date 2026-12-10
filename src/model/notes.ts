import type { Tx } from '../domain/tx'
import { formatDate } from '../format'
import { tripForDate } from './derive'
import { newId, type Note, type Trip } from './types'

// Kladblok (Meer → Kladblok, notes.json.enc): snel gedachten vastleggen, meestal ingesproken via de microfoon van het
// toetsenbord (de app neemt zelf geen geluid op en praat met niemand). Elke notitie krijgt de dag en, als die er is, de
// trip van die dag. Alles is te kopiëren, om bijvoorbeeld in Claude verder uit te werken.

/** Langste notitie (tekens): ruim genoeg voor een paar minuten inspreken. */
export const NOTE_MAX = 10000

export function cleanNoteText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, NOTE_MAX)
}

/** Een nieuwe notitie (id null) of een bestaande bijwerken. Een nieuwe notitie hoort bij de trip van haar datum. */
export async function saveNote(tx: Tx, id: string | null, input: { date: string; text: string }): Promise<Note | null> {
  const text = cleanNoteText(input.text)
  if (!text) return null
  const previous = id ? tx.list('notes.json.enc').find((n) => n.id === id) : undefined
  const tripId = previous ? (previous.date === input.date ? previous.tripId : tripForDate(tx.list('trips.json.enc'), tx.list('legs.json.enc'), input.date)?.id) : tripForDate(tx.list('trips.json.enc'), tx.list('legs.json.enc'), input.date)?.id
  const note: Note = { ...(previous ?? {}), id: previous?.id ?? newId(), date: input.date, text, updatedAt: tx.now, deletedAt: null }
  if (tripId) note.tripId = tripId
  else delete note.tripId
  await tx.put('notes.json.enc', note)
  return note
}

export async function deleteNote(tx: Tx, note: Note): Promise<void> {
  await tx.put('notes.json.enc', { ...note, updatedAt: tx.now, deletedAt: tx.now })
}

/** Levende notities, nieuwste eerst (op datum, dan op tijd van maken of wijzigen). */
export function liveNotes(notes: readonly Note[]): Note[] {
  return notes.filter((n) => n.deletedAt === null && typeof n.text === 'string').sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))
}

/** De kop van een notitie: datum en, als die er is, de trip ("8 dec. 2026 · SV #4 · BVI"). */
export function noteHeading(note: Note, trips: readonly Trip[]): string {
  const trip = note.tripId ? trips.find((t) => t.id === note.tripId && t.deletedAt === null) : undefined
  return [formatDate(note.date), trip?.name].filter(Boolean).join(' · ')
}

/** Notities als platte tekst om te kopiëren: per notitie de kop en de tekst, oudste eerst (zo leest het als een verhaal). */
export function notesAsText(notes: readonly Note[], trips: readonly Trip[]): string {
  return [...notes]
    .reverse()
    .map((n) => `${noteHeading(n, trips)}\n${n.text}`)
    .join('\n\n')
}
