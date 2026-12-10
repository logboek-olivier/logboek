import { Copy, Mic, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { Notify } from '../components/EditSheets'
import { Empty } from '../components/Empty'
import { Icon } from '../components/Icon'
import { NoteField } from '../components/NoteField'
import { Sheet } from '../components/Sheet'
import { useCollection } from '../components/useCollection'
import { todayIso } from '../basis/datum'
import { notitieOpslaan, notitieVerwijderen } from '../domain/kladblok'
import { t } from '../i18n'
import { liveNotes, NOTE_MAX, noteHeading, notesAsText } from '../model/notes'
import type { Note } from '../model/types'
import type { Store } from '../storage/store'

// Meer → Kladblok: snel gedachten vastleggen. Inspreken gaat met de microfoon van het toetsenbord (de app neemt zelf
// geen geluid op). Bovenaan het tekstvak voor een nieuwe notitie, daaronder de notities, nieuwste eerst, ingekort tot
// een paar regels; tik = de hele notitie met Kopiëren, potlood = bewerken. "Kopieer alles" zet alle notities als
// platte tekst op het klembord (om bijvoorbeeld in Claude uit te werken).

// Wat Olivier aan het typen of inspreken was, blijft staan als hij even naar een ander scherm gaat (alleen in het
// geheugen: onversleuteld bewaren mag niet).
let draft = ''

async function copy(text: string, notify: Notify) {
  try {
    await navigator.clipboard.writeText(text)
    notify(t('notes.copied'))
  } catch {
    notify(t('notes.copyFailed'))
  }
}

export function Notes({ store, notify }: { store: Store; notify: Notify }) {
  const notes = liveNotes(useCollection(store, 'notes.json.enc'))
  const trips = useCollection(store, 'trips.json.enc')
  const [text, setTextState] = useState(draft)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<{ kind: 'view' | 'edit'; note: Note } | null>(null)
  const setText = (value: string) => {
    draft = value
    setTextState(value)
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      const { result, undo } = await notitieOpslaan(store, null, { date: todayIso(), text })
      if (result) {
        setText('')
        notify(t('notes.saved'), undo)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="stack-lg notes-screen">
      <header className="page-header">
        <h1>{t('notes.screen')}</h1>
        {notes.length > 0 && (
          <button type="button" className="btn small" onClick={() => void copy(notesAsText(notes, trips), notify)}>
            <Icon icon={Copy} />
            {t('notes.copyAll')}
          </button>
        )}
      </header>

      <form className="stack" onSubmit={(e) => void add(e)}>
        <NoteField label={t('notes.new')} value={text} onChange={setText} maxLength={NOTE_MAX} />
        <button className="btn primary" type="submit" disabled={!text.trim() || busy}>
          <Icon icon={Plus} />
          {t('common.save')}
        </button>
      </form>

      {notes.length === 0 ? (
        <Empty icon={Mic}>{t('notes.empty')}</Empty>
      ) : (
        <ul className="rows">
          {notes.map((n) => (
            <li key={n.id}>
              <button type="button" className="row-button" onClick={() => setOpen({ kind: 'view', note: n })}>
                <span className="row-main">
                  <span className="muted small">{noteHeading(n, trips)}</span>
                  <span className="note-preview">{n.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open?.kind === 'view' && <NoteView store={store} note={open.note} notify={notify} onClose={() => setOpen(null)} onEdit={() => setOpen({ kind: 'edit', note: open.note })} />}
      {open?.kind === 'edit' && <NoteSheet store={store} note={open.note} notify={notify} onClose={() => setOpen(null)} />}
    </section>
  )
}

function NoteView({ store, note, notify, onClose, onEdit }: { store: Store; note: Note; notify: Notify; onClose: () => void; onEdit: () => void }) {
  const current = useCollection(store, 'notes.json.enc').find((n) => n.id === note.id) ?? note
  const trips = useCollection(store, 'trips.json.enc')
  return (
    <Sheet title={noteHeading(current, trips)} kicker={t('notes.kicker')} onClose={onClose} onEdit={onEdit}>
      <div className="stack view">
        <p className="note-text">{current.text}</p>
        <button type="button" className="btn" onClick={() => void copy(current.text, notify)}>
          <Icon icon={Copy} />
          {t('notes.copy')}
        </button>
      </div>
    </Sheet>
  )
}

function NoteSheet({ store, note, notify, onClose }: { store: Store; note: Note; notify: Notify; onClose: () => void }) {
  const [text, setText] = useState(note.text)
  const [date, setDate] = useState(note.date)
  const [busy, setBusy] = useState(false)
  const ok = text.trim() !== '' && /^\d{4}-\d{2}-\d{2}$/.test(date)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ok || busy) return
    setBusy(true)
    const { undo } = await notitieOpslaan(store, note.id, { date, text })
    onClose()
    notify(t('notes.saved'), undo)
  }

  async function remove() {
    const undo = await notitieVerwijderen(store, note)
    onClose()
    notify(t('toast.deleted'), undo)
  }

  return (
    <Sheet title={t('notes.edit')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label>
          {t('field.date')}
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <NoteField label={t('notes.text')} value={text} onChange={setText} maxLength={NOTE_MAX} />
        <div className="sheet-actions">
          <button className="btn primary" type="submit" disabled={!ok || busy}>
            {t('common.save')}
          </button>
          <button className="btn danger" type="button" onClick={() => void remove()}>
            <Icon icon={Trash2} />
            {t('common.delete')}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
