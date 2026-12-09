import { CalendarPlus, CalendarDays, Check, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Suspense, useState, type FormEvent } from 'react'
import { addDays, todayIso } from '../basis/datum'
import { berichtMarkeren } from '../domain/berichten'
import { ritmeAfvinken, ritmeOverslaan, ritmePuntToevoegen, ritmePuntVerwijderen, ritmeVerplaatsen } from '../domain/weekritme'
import { formatWeekday } from '../format'
import { t, type MessageKey } from '../i18n'
import { lazyComponent } from '../lazy'
import { effectiveChecklists } from '../model/checklists'
import { nameWithCounter } from '../model/counters'
import { currentSettings } from '../model/settings'
import type { Trip } from '../model/types'
import { allRhythm, rhythmForTrip, rhythmIcs, rhythmToday, type RhythmTask } from '../model/weekritme'
import { shareOrDownload } from '../share'
import type { Store } from '../storage/store'
import type { Notify } from './EditSheets'
import { useInFold } from './Fold'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { useCollection } from './useCollection'
import { useCounters } from './useCounters'

// Weekritme (src/model/weekritme.ts): op de periodepagina van een werktrip de punten van die week per dag (met de
// introductie van de volgende trip als die in deze week valt), op Vandaag de open punten van vandaag en eerder.
// Vakje = gedaan; tik op de regel = het bericht maken of de checklist openen; het agenda-icoon = een andere dag of
// overslaan. Gedane en overgeslagen punten staan ingeklapt onderaan.

const MessageSheet = lazyComponent(() => import('./MessageSheets').then((m) => m.MessageSheet))
const ChecklistSheet = lazyComponent(() => import('./ChecklistSheet').then((m) => m.ChecklistSheet))

const APP_LINK = 'https://logboek-olivier.github.io/logboek/?weekritme'

/** Alle punten van alle werktrips, uit de opgeslagen gegevens. */
export function useRhythm(store: Store): RhythmTask[] {
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const checklists = effectiveChecklists(useCollection(store, 'checklists.json.enc'))
  const settings = currentSettings(useCollection(store, 'settings.json.enc'))
  return allRhythm(trips, legs, checklists, settings)
}

/** De titel van een punt ("Introductie SV #5 · BVI", "Check-in boot", een eigen titel). */
export function useRhythmTitle(store: Store): (task: RhythmTask) => string {
  const counters = useCounters(store)
  return (task) => {
    if (task.title) return task.title
    const trip = nameWithCounter(task.trip, counters.get(task.trip.id))
    if (task.rhythmKey === 'introductie' || task.rhythmKey === 'afsluiting') return t(`rhythm.task.${task.rhythmKey}`, { trip })
    return t(`rhythm.task.${task.rhythmKey}` as MessageKey as 'rhythm.title')
  }
}

type Open = { kind: 'message' | 'checklist' | 'task'; task: RhythmTask } | { kind: 'add' } | null

/** Weekritme op de periodepagina van een trip. */
export function WeekRhythm({ store, notify, trip, heading: Heading }: { store: Store; notify: Notify; trip: Trip; heading: 'h2' | 'h3' }) {
  const all = useRhythm(store)
  const title = useRhythmTitle(store)
  const tasks = rhythmForTrip(trip, all)
  const [showDone, setShowDone] = useState(false)
  const [open, setOpen] = useState<Open>(null)
  const inFold = useInFold()
  if (tasks.length === 0) return null
  const openTasks = tasks.filter((x) => !x.done && !x.skipped)
  const closed = tasks.filter((x) => x.done || x.skipped)
  const days = [...new Set(openTasks.map((x) => x.date))]

  return (
    <div className="section stack-sm week-rhythm">
      {!inFold && (
        <div className="row">
          <Heading className="grow">{t('rhythm.title')}</Heading>
          <span className="muted small">{t('checklist.count', { done: closed.length, n: tasks.length })}</span>
        </div>
      )}
      {days.map((day) => (
        <div key={day} className="rhythm-day">
          <h4 className="muted small rhythm-date">{formatWeekday(day)}</h4>
          <ul className="rows">
            {openTasks
              .filter((x) => x.date === day)
              .map((x) => (
                <RhythmRow key={`${x.trip.id}:${x.key}`} store={store} notify={notify} task={x} title={title(x)} other={x.trip.id !== trip.id} onOpen={setOpen} />
              ))}
          </ul>
        </div>
      ))}
      {closed.length > 0 && (
        <>
          <button type="button" className="btn link small rhythm-done-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
            <Icon icon={showDone ? ChevronDown : ChevronRight} />
            {t('rhythm.doneCount', { n: closed.length })}
          </button>
          {showDone && (
            <ul className="rows">
              {closed.map((x) => (
                <RhythmRow key={`${x.trip.id}:${x.key}`} store={store} notify={notify} task={x} title={title(x)} other={x.trip.id !== trip.id} onOpen={setOpen} />
              ))}
            </ul>
          )}
        </>
      )}
      <div className="row wrap">
        <button type="button" className="btn small" onClick={() => setOpen({ kind: 'add' })}>
          <Icon icon={Plus} />
          {t('rhythm.add')}
        </button>
        {openTasks.length > 0 && (
          <button type="button" className="btn small" onClick={() => void shareOrDownload(new File([rhythmIcs(openTasks, title, APP_LINK)], 'weekritme.ics', { type: 'text/calendar' }), t('rhythm.title'))}>
            <Icon icon={CalendarPlus} />
            {t('rhythm.toCalendar')}
          </button>
        )}
      </div>
      <RhythmSheets store={store} notify={notify} open={open} title={title} onClose={() => setOpen(null)} addTrip={trip} />
    </div>
  )
}

/** Vandaag: de open punten van vandaag en eerder die nog zin hebben. */
export function RhythmToday({ store, notify }: { store: Store; notify: Notify }) {
  const all = useRhythm(store)
  const title = useRhythmTitle(store)
  const [open, setOpen] = useState<Open>(null)
  const today = todayIso()
  const tasks = rhythmToday(all, today)
  if (tasks.length === 0 && !open) return null
  return (
    <div className="card card-body stack-sm week-rhythm rhythm-today">
      <h2>{t('rhythm.today')}</h2>
      <ul className="rows">
        {tasks.map((x) => (
          <RhythmRow key={`${x.trip.id}:${x.key}`} store={store} notify={notify} task={x} title={title(x)} late={x.date < today} onOpen={setOpen} />
        ))}
      </ul>
      <RhythmSheets store={store} notify={notify} open={open} title={title} onClose={() => setOpen(null)} />
    </div>
  )
}

function RhythmRow({ store, notify, task, title, other = false, late = false, onOpen }: { store: Store; notify: Notify; task: RhythmTask; title: string; other?: boolean; late?: boolean; onOpen: (open: Open) => void }) {
  const [busy, setBusy] = useState(false)
  const today = todayIso()
  async function toggle() {
    if (busy) return
    setBusy(true)
    try {
      if (task.action.kind === 'bericht') {
        const undo = await berichtMarkeren(store, task.trip.id, task.action.message, task.done ? null : 'verstuurd', today)
        notify(task.done ? t('rhythm.reopened') : t('rhythm.done'), undo)
      } else {
        const undo = await ritmeAfvinken(store, task.trip.id, task.key, task.done ? null : today)
        notify(task.done ? t('rhythm.reopened') : t('rhythm.done'), undo)
      }
    } finally {
      setBusy(false)
    }
  }
  const primary = () => onOpen({ kind: task.action.kind === 'bericht' ? 'message' : task.action.kind === 'checklist' ? 'checklist' : 'task', task })
  const value = task.action.kind === 'bericht' && !task.done ? t('rhythm.make') : task.progress ? t('checklist.count', { done: task.progress.done, n: task.progress.total }) : ''
  const sub = [late ? formatWeekday(task.date) : '', task.date !== task.plannedDate ? t('rhythm.moved') : '', task.skipped ? t('rhythm.skipped') : ''].filter(Boolean).join(' · ')
  // Een checklist die helemaal is afgevinkt, is gedaan; uitvinken gaat dan in de lijst zelf.
  const locked = task.action.kind === 'checklist' && task.progress !== undefined && task.progress.total > 0 && task.progress.done === task.progress.total
  return (
    <li className={`rhythm-row${task.done ? ' is-done' : ''}${task.skipped ? ' is-skipped' : ''}${other ? ' is-other' : ''}`}>
      <button type="button" className="rhythm-check" role="checkbox" aria-checked={task.done} aria-label={`${t('rhythm.markDone')}: ${title}`} disabled={busy || locked} onClick={() => void toggle()}>
        {task.done && <Icon icon={Check} />}
      </button>
      <button type="button" className="row-button rhythm-main" onClick={primary}>
        <span className="row-main">
          <span>{title}</span>
          {sub && <span className={`muted small${late ? ' warning' : ''}`}>{sub}</span>}
        </span>
        {value && <span className="row-value small">{value}</span>}
      </button>
      <button type="button" className="btn icon" aria-label={`${t('rhythm.change')}: ${title}`} onClick={() => onOpen({ kind: 'task', task })}>
        <Icon icon={CalendarDays} />
      </button>
    </li>
  )
}

function RhythmSheets({ store, notify, open, title, onClose, addTrip }: { store: Store; notify: Notify; open: Open; title: (task: RhythmTask) => string; onClose: () => void; addTrip?: Trip }) {
  if (!open) return null
  return (
    <Suspense fallback={null}>
      {open.kind === 'message' && open.task.action.kind === 'bericht' && <MessageSheet store={store} notify={notify} trip={open.task.trip} kind={{ kind: open.task.action.message }} onClose={onClose} />}
      {open.kind === 'checklist' && open.task.action.kind === 'checklist' && <ChecklistSheet store={store} trip={open.task.trip} list={open.task.action.list} notify={notify} onClose={onClose} />}
      {open.kind === 'task' && <TaskSheet store={store} notify={notify} task={open.task} title={title(open.task)} onClose={onClose} />}
      {open.kind === 'add' && addTrip && <AddSheet store={store} notify={notify} trip={addTrip} onClose={onClose} />}
    </Suspense>
  )
}

/** Een punt: een andere dag kiezen, terug naar het ritme, overslaan, en een eigen punt verwijderen. */
function TaskSheet({ store, notify, task, title, onClose }: { store: Store; notify: Notify; task: RhythmTask; title: string; onClose: () => void }) {
  const [date, setDate] = useState(task.date)
  const own = task.key.startsWith('eigen:')
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    if (date !== task.date) {
      const undo = await ritmeVerplaatsen(store, task.trip.id, task.key, date, task.plannedDate)
      notify(t('rhythm.movedTo', { date: formatWeekday(date) }), undo)
    }
    onClose()
  }

  async function skip() {
    const undo =
      task.action.kind === 'bericht'
        ? await berichtMarkeren(store, task.trip.id, task.action.message, task.skipped ? null : 'niet-nodig', todayIso())
        : await ritmeOverslaan(store, task.trip.id, task.key, task.skipped ? null : todayIso())
    onClose()
    notify(task.skipped ? t('rhythm.reopened') : t('rhythm.skippedToast'), undo)
  }

  async function reset() {
    const undo = await ritmeVerplaatsen(store, task.trip.id, task.key, null, task.plannedDate)
    onClose()
    notify(t('rhythm.movedTo', { date: formatWeekday(task.plannedDate) }), undo)
  }

  async function remove() {
    const undo = await ritmePuntVerwijderen(store, task.trip.id, task.key.slice(6))
    onClose()
    notify(t('toast.deleted'), undo)
  }

  return (
    <Sheet title={title} kicker={t('rhythm.title')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void save(e)}>
        <label>
          {t('rhythm.day')}
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <div className="row wrap">
          <button type="button" className="chip" onClick={() => setDate(addDays(date, -1))}>
            {t('rhythm.dayEarlier')}
          </button>
          <button type="button" className="chip" onClick={() => setDate(addDays(date, 1))}>
            {t('rhythm.dayLater')}
          </button>
        </div>
        <div className="sheet-actions">
          <button className="btn primary" type="submit" disabled={!valid}>
            {t('common.save')}
          </button>
          {!own && task.date !== task.plannedDate && (
            <button type="button" className="btn" onClick={() => void reset()}>
              {t('rhythm.backToPlan')}
            </button>
          )}
          {!task.done && (
            <button type="button" className="btn quiet" onClick={() => void skip()}>
              {task.skipped ? t('rhythm.unskip') : t('rhythm.skip')}
            </button>
          )}
        </div>
        {own && (
          <div className="sheet-actions rhythm-delete">
            <button type="button" className="btn danger" onClick={() => void remove()}>
              <Icon icon={Trash2} />
              {t('common.delete')}
            </button>
          </div>
        )}
      </form>
    </Sheet>
  )
}

/** Een eigen punt toevoegen aan het weekritme van deze trip. */
function AddSheet({ store, notify, trip, onClose }: { store: Store; notify: Notify; trip: Trip; onClose: () => void }) {
  const today = todayIso()
  const initial = trip.startDate && trip.endDate && today >= trip.startDate && today <= trip.endDate ? today : (trip.startDate ?? today)
  const [text, setText] = useState('')
  const [date, setDate] = useState(initial)
  const ok = text.trim() !== '' && /^\d{4}-\d{2}-\d{2}$/.test(date)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ok) return
    const { undo } = await ritmePuntToevoegen(store, trip.id, text, date)
    onClose()
    notify(t('rhythm.added'), undo)
  }

  return (
    <Sheet title={t('rhythm.add')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label>
          {t('rhythm.what')}
          <input type="text" autoComplete="off" autoCapitalize="sentences" autoFocus maxLength={120} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label>
          {t('rhythm.day')}
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <div className="sheet-actions">
          <button className="btn primary" type="submit" disabled={!ok}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
