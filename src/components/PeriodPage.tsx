import { potsOf, spreadCosts, touchesSpread } from '../model/spread'
import { currentSettings } from '../model/settings'
import { Eye, EyeOff, ListChecks, Pencil, Plus, Users } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { formatDate, formatDateRange, formatDateShort, formatMoney } from '../format'
import { t, useLang } from '../i18n'
import { kindLabel } from '../i18n/labels'
import { checkedItems, checklistsFor, effectiveChecklists } from '../model/checklists'
import { nameWithCounter } from '../model/counters'
import { courseLabel, effectiveCurricula, localized } from '../model/curricula'
import { active, totalNm } from '../model/derive'
import { guestLabel, participantName, returningGuests } from '../model/guests'
import { stayName, type Period } from '../model/periods'
import { eurValue, getRates, subscribeRates } from '../model/rates'
import { splitLegs } from '../model/leg-trip'
import { activeStudents } from '../model/students'
import { type Leg, type Participant, type StayPeriod, type Transaction, type Trip, type WeekType } from '../model/types'
import { missingDays, needsClosing, nextDayToLog, planWeek, studentWeek, weekView } from '../model/weeks'
import { useIsDemo } from './DemoBar'
import { openAdd, openStudent } from '../navigation'
import { PlansView } from '../screens/Planning'
import { StudentRow, StudentsView } from '../screens/Students'
import type { Store } from '../storage/store'
import { ChecklistSheet, NewChecklistButton } from './ChecklistSheet'
import { TripClaims } from './Claims'
import { LegSheet, type Notify } from './EditSheets'
import { Icon } from './Icon'
import { PeriodMoneyAddSheet, type MoneyAdd } from './PeriodMoneyAdd'
import { TripHead, TripRouteSection } from './TripOverview'
import { TripMessages } from './MessageSheets'
import { PeriodActions } from './PeriodMenu'
import { PersonSheet } from './PersonSheet'
import { LessonWeek } from './LessonWeek'
import { TripMoneySection } from './TripMoney'
import { useRhythm, useRhythmTitle, WeekRhythm } from './WeekRhythm'
import { Fold, useInFold } from './Fold'
import { rhythmForTrip } from '../model/weekritme'
import { useCollection } from './useCollection'
import { useCounters } from './useCounters'
import { LegView, ParticipantView, TransactionView } from './Views'
import { CloseWeekSheet } from './WeekSheet'
import { formatNm } from '../format'
import { checklistToevoegen, terugkerendeGastBeantwoorden } from '../domain/trips'
import { persoonToevoegen } from '../domain/training'
import { daysBetween, todayIso } from '../basis/datum'

// Eén periodepagina, overal hetzelfde (Deze trip, het tripoverzicht uit de agenda, het Logboek, Vandaag en de lijst met
// periodes), in een vaste volgorde: Overzicht · Route en dagen · Mensen · Planning · Geld · Notities en terugblik. Een
// onderdeel staat er alleen als het bij de soort past (docs/PERIODEMODEL.md). Bewerken via het potlood: de periode met
// zijn gelogde dagen.

export interface PeriodPageProps {
  store: Store
  period: Period
  notify: Notify
  /** 'page' = Deze trip (planning en checklists van studenten volledig); 'sheet' = in een onderblad. */
  mode: 'page' | 'sheet'
  /** Potlood in de kop (in een onderblad staat het potlood in de kop van het blad). */
  onEdit?: () => void
  /** Na "Periode verwijderen" (onderaan de pagina): het blad sluiten. */
  onDeleted?: () => void
  /** Planning of student open (volledig scherm in Deze trip): de andere onderdelen wijken. */
  planOpen?: boolean
  studentOpen?: boolean
  onPlanDetail?: (open: boolean) => void
  onStudentDetail?: (open: boolean) => void
}

const noop = () => undefined

export function PeriodPage(props: PeriodPageProps) {
  return props.period.view ? <WaterPeriod {...props} trip={props.period.view.trip} /> : props.period.stay ? <LandPeriod {...props} stay={props.period.stay} /> : null
}

function WaterPeriod({ store, notify, mode, onEdit, onDeleted, planOpen = false, studentOpen = false, onPlanDetail, onStudentDetail, trip: given }: PeriodPageProps & { trip: Trip }) {
  const detail = planOpen || studentOpen
  const lang = useLang()
  const demo = useIsDemo()
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  const plans = useCollection(store, 'plans.json.enc')
  const students = useCollection(store, 'students.json.enc')
  const transactions = useCollection(store, 'transactions.json.enc')
  const settingsRecords = useCollection(store, 'settings.json.enc')
  const curricula = effectiveCurricula(useCollection(store, 'curricula.json.enc'))
  const counters = useCounters(store)
  const checklists = effectiveChecklists(useCollection(store, 'checklists.json.enc'))
  const allRhythmTasks = useRhythm(store)
  const rhythmTitle = useRhythmTitle(store)
  const [participant, setParticipant] = useState<Participant | null>(null)
  const [closing, setClosing] = useState(false)
  const [adding, setAdding] = useState<MoneyAdd | null>(null)
  const [addingPerson, setAddingPerson] = useState(false)
  const trip = trips.find((x) => x.id === given.id) ?? given
  const live = active(legs)
  const full = weekView(trip, live)
  const { inside, outside } = splitLegs(trip, live)
  // De route en de dagen: alleen wat binnen de datums van de trip valt.
  const view = { ...full, legs: inside, days: inside.length, nm: Math.round(inside.reduce((n, l) => n + totalNm(l), 0) * 10) / 10 }
  const counter = counters.get(trip.id)
  const today = todayIso()
  const people = trip.participants ?? []
  const returning = returningGuests(trip, trips, legs)
  const missing = missingDays(view, today)
  const nextDay = nextDayToLog(view, today)
  const teaching = view.kind === 'werk' && view.type === 'training-geven'
  const tripStudents = activeStudents(students).filter((st) => studentWeek(st, trips, legs) === trip.id)
  const ownPlans = plans.filter((p) => p.deletedAt === null && planWeek(p, trips, legs) === trip.id)
  // De oude checklists per ASA-onderwerp en het oude weekplan alleen bij een trip die ze gebruikt (een cursus bij een
  // deelnemer of student, of al een planning); anders is de Lesweek genoeg.
  const hasCourses = people.some((p) => p.curriculumId) || tripStudents.some((st) => st.curriculumId)
  const Heading = mode === 'page' ? 'h2' : 'h3'
  // Ook een week zonder eigen geld die onder een verdeelde uitgave valt, heeft een geldblok (de eigenlijke kosten).
  const pots = potsOf(currentSettings(settingsRecords))
  const moneyCount = transactions.filter((tx) => tx.deletedAt === null && tx.tripId === trip.id).length
  const hasMoney = moneyCount > 0 || touchesSpread(trip.id, spreadCosts(transactions, trips, legs, today, pots))
  // Samenvattingen voor de ingeklapte onderdelen.
  const rhythm = rhythmForTrip(trip, allRhythmTasks)
  const rhythmOpen = rhythm.filter((x) => !x.done && !x.skipped)
  const rhythmSummary = rhythmOpen.length === 0 ? t('fold.rhythmDone') : t('fold.rhythm', { n: rhythmOpen.length, next: rhythmTitle(rhythmOpen[0]!), day: formatDateShort(rhythmOpen[0]!.date) })
  const peopleSummary = people.length === 0 ? t('fold.nobody') : people.slice(0, 3).map((p) => participantName(p, people)).join(', ') + (people.length > 3 ? ` +${people.length - 3}` : '')
  const sent = Object.values(trip.messages ?? {}).filter((m) => m?.status === 'verstuurd').length
  const tripLists = view.typeSuggested ? [] : checklistsFor(checklists, view.type)
  const listsDone = tripLists.reduce((n, l) => n + checkedItems(trip, l).size, 0)
  const listsTotal = tripLists.reduce((n, l) => n + l.items.length, 0)
  const notesSummary = trip.review?.rating !== undefined ? t('period.rating', { n: trip.review.rating }) : (trip.note ?? '').split('\n')[0]!.slice(0, 60)
  const returningNotices = returning.length > 0 && (
    <div className="stack-sm">
            {returning.map((r) => {
              const name = participantName(r.participant, people)
              return (
                <div key={r.participant.id} className="notice returning-guest">
                  <span>{t('guest.same', { name, previous: guestLabel(r.previous), trip: r.previousTrip.name })}</span>
                  <span className="notice-actions">
                    <button
                      className="btn small primary"
                      onClick={async () => {
                        await terugkerendeGastBeantwoorden(store, trip.id, r.participant.id, r.previous)
                        notify(t('guest.linked', { name }))
                      }}
                    >
                      {t('guest.yes')}
                    </button>
                    <button
                      className="btn small"
                      onClick={async () => {
                        await terugkerendeGastBeantwoorden(store, trip.id, r.participant.id, null)
                        notify(t('guest.notLinked', { name }))
                      }}
                    >
                      {t('guest.no')}
                    </button>
                  </span>
                </div>
              )
            })}
    </div>
  )

  return (
    <div className="stack-lg period-page">
      {!detail && (
        <>
          {/* 1. Overzicht */}
          <TripHead view={view} counter={counter} legs={legs} compact={mode === 'sheet'} onEdit={onEdit} />
          {missing.length > 0 && (
            <div className="notice">
              <p className="small">{t('trip.missingDays', { n: missing.length })}</p>
              <button className="btn small primary" onClick={() => openAdd({ date: missing[0]!, tripId: trip.id })}>
                {t('trip.logMissing', { date: formatDate(missing[0]!) })}
              </button>
            </div>
          )}

          {/* Weekritme: wat Olivier deze week doet, per dag (alleen bij werk met datums). */}
          {view.kind === 'werk' && rhythm.length > 0 && (
            <Fold id="ritme" title={t('rhythm.title')} summary={rhythmSummary} heading={Heading}>
              <WeekRhythm store={store} notify={notify} trip={trip} heading={Heading} />
            </Fold>
          )}

          {returningNotices}

          {/* 2. Route en dagen */}
          <Fold id="route" title={t('period.routeAndDays')} summary={t('fold.route', { n: view.days, nm: formatNm(view.nm) })} heading={Heading}>
            <TripRouteSection store={store} view={view} notify={notify} />
            <PeriodDays store={store} legs={inside} notify={notify} nm={view.nm} />
            {outside.length > 0 && <OutsideDays store={store} trip={trip} legs={outside} notify={notify} />}
            <button className="btn" onClick={() => openAdd({ date: nextDay, tripId: trip.id })}>
              <Icon icon={Plus} />
              {t('trip.addDay')}
            </button>
          </Fold>

          {/* 3. Mensen */}
          <Fold id="mensen" title={t('period.people')} summary={peopleSummary} heading={Heading}>
            {people.length > 0 && (
              <ul className="participant-chips">
                {people.map((p) => {
                  const course = curricula.find((c) => c.id === p.curriculumId)
                  return (
                    <li key={p.id}>
                      <button type="button" className="chip-static participant-chip" onClick={() => setParticipant(p)} aria-label={`${t('participant.open')}: ${participantName(p, people)}`}>
                        <Icon icon={Users} />
                        <span>{participantName(p, people)}</span>
                        {(p.level || course) && <span className="muted small">{[p.level ? t(`level.${p.level}`) : '', course ? courseLabel(course, lang) : ''].filter(Boolean).join(' · ')}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <button type="button" className="btn" onClick={() => setAddingPerson(true)}>
              <Icon icon={Plus} />
              {t('people.add')}
            </button>
            {mode === 'sheet' && tripStudents.length > 0 && <h4>{t('students.title')}</h4>}
            {mode === 'sheet' && tripStudents.length > 0 && (
              <ul className="rows">
                {tripStudents.map((st) => (
                  <StudentRow key={st.id} student={st} course={curricula.find((c) => c.id === st.curriculumId)} onOpen={() => openStudent(st.id)} />
                ))}
              </ul>
            )}
          </Fold>

          {/* Lesweek: afvinken per blok, bij les geven of met studenten. */}
          {(teaching || people.some((p) => p.role === 'student')) && (
            <Fold id="lesweek" title={t('lesson.title')} summary={t('fold.lesson', { n: Object.keys(trip.lessonChecks ?? {}).length })} heading={Heading}>
              <LessonWeek store={store} trip={trip} notify={notify} heading={Heading} />
            </Fold>
          )}

          {/* Berichten aan de gasten (introductie, afsluiting, eigen soorten): alleen bij werk. */}
          {view.kind === 'werk' && (
            <Fold id="berichten" title={t('msg.section')} summary={sent > 0 ? t('fold.sent', { n: sent }) : t('fold.noneSent')} heading={Heading}>
              <TripMessages store={store} notify={notify} trip={trip} heading={Heading} />
            </Fold>
          )}
        </>
      )}
      {mode === 'page' && hasCourses && !planOpen && (
        <div className="section">
          {!detail && <Heading>{t('week.checklists')}</Heading>}
          <StudentsView store={store} notify={notify} curricula={curricula} scope={{ kind: 'week', week: trip }} onDetail={onStudentDetail ?? noop} />
        </div>
      )}

      {/* 4. Planning: lesplanning (bij les geven) en de vaste checklists bij de soort trip. */}
      {/* Oude planningen (van vóór de Lesweek): alleen nog te openen, een nieuwe planning maakt de Lesweek. */}
      {mode === 'page' && ownPlans.length > 0 && !studentOpen && (
        <div className="section">
          {!detail && <Heading>{t('plan.list')}</Heading>}
          <PlansView store={store} notify={notify} curricula={curricula} week={trip} onDetail={onPlanDetail ?? noop} allowNew={false} />
        </div>
      )}
      {!detail && (
        <>
          {mode === 'sheet' && ownPlans.length > 0 && (
            <div className="section">
              <Heading>{t('plan.list')}</Heading>
              <ul className="rows">
                {ownPlans.map((p) => (
                  <li key={p.id} className="row-item">
                    <span className="row-main">
                      <span>{p.title}</span>
                      <span className="muted small">{t('unit.days', { n: p.dayCount })}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* Alleen bij een vastgelegde soort: nooit lijsten op basis van een gok uit de naam. */}
          {!view.typeSuggested && (
            <Fold id="lijsten" title={t('checklist.section')} summary={t('checklist.count', { done: listsDone, n: listsTotal })} heading={Heading}>
              <TripChecklists store={store} notify={notify} trip={trip} type={view.type} heading={Heading} />
            </Fold>
          )}

          {/* 5. Geld */}
          {/* Geen bedragen in de samenvatting: Vandaag en Deze trip staan ook open als studenten meekijken. */}
          <Fold id="geld" title={t('week.money')} summary={moneyCount > 0 ? t('fold.money', { n: moneyCount }) : hasMoney ? undefined : t('fold.noMoney')} heading={Heading}>
            <div className="stack-sm period-money">
              <TripMoneySection store={store} trip={trip} heading={Heading} />
              <TripClaims store={store} trip={trip} notify={notify} heading={mode === 'page' ? 'h2' : 'h3'} />
              <MoneyButtons onAdd={setAdding} claims={view.kind === 'werk' && !demo} />
            </div>
          </Fold>

          {/* 6. Notities en terugblik */}
          {(trip.note || trip.review) && (
            <Fold id="notities" title={t('period.notes')} summary={notesSummary} heading={Heading}>
              <Review trip={trip} heading={Heading} />
            </Fold>
          )}
          {needsClosing(full, today) && (
            <div className="notice">
              <p className="small">{t('week.closePrompt', { name: trip.name })}</p>
              <button className="btn small primary" onClick={() => setClosing(true)}>
                {t('week.close')}
              </button>
            </div>
          )}
        </>
      )}
      {!detail && <PeriodActions store={store} notify={notify} trip={trip} onDeleted={onDeleted} />}
      {addingPerson && (
        <PersonSheet
          person={null}
          trips={[trip]}
          tripLabel={(x) => x.name}
          defaultTripId={trip.id}
          fixedTrip
          defaultRole={teaching ? 'student' : view.type === 'skipper-charter' ? 'gast' : view.type === 'delivery' ? 'crew' : 'medezeiler'}
          onClose={() => setAddingPerson(false)}
          onSave={(form) =>
            void persoonToevoegen(store, trip.id, { firstName: form.firstName, role: form.role, country: form.country, tag: form.tag }).then(({ undo }) => {
              setAddingPerson(false)
              notify(t('people.added'), undo)
            })
          }
        />
      )}
      {participant && <ParticipantView store={store} trip={trip} participant={participant} notify={notify} onClose={() => setParticipant(null)} onOpenStudent={openStudent} />}
      {closing && <CloseWeekSheet store={store} trip={trip} notify={notify} onClose={() => setClosing(false)} />}
      {adding && <PeriodMoneyAddSheet store={store} what={adding} periodId={trip.id} title={nameWithCounter(trip, counter)} onClose={() => setAdding(null)} notify={notify} />}
    </div>
  )
}

function LandPeriod({ store, notify, period, onDeleted, stay: given }: PeriodPageProps & { stay: StayPeriod }) {
  const stays = useCollection(store, 'periods.json.enc')
  const stay = stays.find((s) => s.id === given.id) ?? given
  const [adding, setAdding] = useState<MoneyAdd | null>(null)
  const days = daysBetween(stay.startDate, stay.endDate) + 1
  const travel = stay.kind === 'reis' ? [[stay.travel?.from, stay.travel?.to].filter(Boolean).join(' → '), stay.travel?.by ? t(`travelMode.${stay.travel.by}`) : ''].filter(Boolean).join(' · ') : ''
  return (
    <div className="stack-lg period-page">
      {/* 1. Overzicht */}
      <div className="card trip-head">
        <div className="trip-head-title">
          <p className="muted small">{[t(`periodKind.${stay.kind}`), formatDateRange(stay.startDate, stay.endDate)].join(' · ')}</p>
        </div>
        <p className="muted small">{t('unit.days', { n: days })}</p>
        {travel && <p className="muted small">{travel}</p>}
      </div>
      {/* 5. Geld */}
      <div className="section stack-sm period-money">
        <PeriodTransactions store={store} periodId={stay.id} notify={notify} />
        <MoneyButtons onAdd={setAdding} claims={false} income={false} />
      </div>
      {/* 6. Notities */}
      {stay.note && (
        <div className="section">
          <h3>{t('field.note')}</h3>
          <p className="note-text">{stay.note}</p>
        </div>
      )}
      <PeriodActions store={store} notify={notify} stay={stay} onDeleted={onDeleted} />
      {adding && <PeriodMoneyAddSheet store={store} what={adding} periodId={stay.id} title={period.name || stayName(stay)} onClose={() => setAdding(null)} notify={notify} />}
    </div>
  )
}

/** "+ Uitgave", "+ Inkomsten", "+ Declaratie" direct bij de periode. */
function MoneyButtons({ onAdd, claims, income = true }: { onAdd: (what: MoneyAdd) => void; claims: boolean; income?: boolean }) {
  return (
    <div className="row wrap period-money-buttons">
      <button type="button" className="btn small" onClick={() => onAdd('uitgave')}>
        <Icon icon={Plus} />
        {t('period.addExpense')}
      </button>
      {income && (
        <button type="button" className="btn small" onClick={() => onAdd('inkomsten')}>
          <Icon icon={Plus} />
          {t('period.addIncome')}
        </button>
      )}
      {claims && (
        <button type="button" className="btn small" onClick={() => onAdd('declaratie')}>
          <Icon icon={Plus} />
          {t('period.addClaim')}
        </button>
      )}
    </div>
  )
}

/** Het geld van een periode aan land: wat eraan hangt, bedragen pas na "Toon bedragen". */
function PeriodTransactions({ store, periodId, notify }: { store: Store; periodId: string; notify: Notify }) {
  const list = useCollection(store, 'transactions.json.enc')
    .filter((tx) => tx.deletedAt === null && tx.tripId === periodId)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  useSyncExternalStore(subscribeRates, getRates)
  const [shown, setShown] = useState(false)
  const [open, setOpen] = useState<Transaction | null>(null)
  return (
    <>
      <div className="section-head">
        <h3>{t('week.money')}</h3>
        {list.length > 0 && (
          <button className="btn link small" onClick={() => setShown(!shown)} aria-pressed={shown}>
            <Icon icon={shown ? EyeOff : Eye} />
            {t(shown ? 'week.hideAmounts' : 'week.showAmounts')}
          </button>
        )}
      </div>
      {list.length > 0 && shown && (
        <ul className="rows">
          {list.map((tx) => {
            const eur = eurValue(tx)
            return (
              <li key={tx.id}>
                <button type="button" className="row-button" onClick={() => setOpen(tx)}>
                  <span className="row-main">
                    <span>{tx.note || kindLabel(tx.kind)}</span>
                    <span className="muted small">{[kindLabel(tx.kind), formatDate(tx.date)].join(' · ')}</span>
                  </span>
                  <span className="row-value">{eur ? formatMoney(eur.eur, 'EUR') : formatMoney(tx.amount, tx.currency)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {open && <TransactionView store={store} tx={open} notify={notify} onClose={() => setOpen(null)} />}
    </>
  )
}

/** De gelogde dagen: tik = bekijken, potlood = bewerken (met Verwijderen onderaan). */
export function PeriodDays({ store, legs, notify, nm }: { store: Store; legs: readonly Leg[]; notify: Notify; nm?: number }) {
  const [open, setOpen] = useState<Leg | null>(null)
  const [edit, setEdit] = useState<Leg | null>(null)
  const sorted = [...legs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.updatedAt < b.updatedAt ? -1 : 1))
  return (
    <div className="stack-sm">
      <div className="section-head">
        <h3>{t('week.sailedDays')}</h3>
        {nm !== undefined && <span className="num">{formatNm(nm)}</span>}
      </div>
      {sorted.length === 0 ? (
        <p className="muted">{t('week.noDays')}</p>
      ) : (
        <ul className="rows">
          {sorted.map((leg) => (
            <li key={leg.id} className="leg-row">
              <button className="row-button leg-button" onClick={() => setOpen(leg)} aria-label={t('trip.openDay', { date: formatDate(leg.date) })}>
                <span className="row-main">
                  <span>{[leg.fromPlace, leg.toPlace].filter(Boolean).join(' → ') || '–'}</span>
                  <span className="muted small">{formatDate(leg.date)}</span>
                </span>
                <span className="row-value">{formatNm(totalNm(leg))}</span>
              </button>
              <button type="button" className="btn icon" aria-label={t('trip.editDay', { date: formatDate(leg.date) })} onClick={() => setEdit(leg)}>
                <Icon icon={Pencil} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <LegView store={store} leg={open} notify={notify} onClose={() => setOpen(null)} />}
      {edit && <LegSheet store={store} leg={edit} notify={notify} onClose={() => setEdit(null)} />}
    </div>
  )
}

/** Dagen van deze trip die buiten zijn datums vallen: alleen ter informatie, te bewerken; de app verplaatst niets. */
function OutsideDays({ store, trip, legs, notify }: { store: Store; trip: Trip; legs: readonly Leg[]; notify: Notify }) {
  const [edit, setEdit] = useState<Leg | null>(null)
  return (
    <div className="stack-sm outside-days">
      <p className="muted small">{t('period.outsideDays', { n: legs.length, range: trip.startDate && trip.endDate ? formatDateRange(trip.startDate, trip.endDate) : '' })}</p>
      <ul className="plain-list">
        {legs.map((leg) => (
          <li key={leg.id} className="row wrap">
            <span className="grow small">
              {formatDate(leg.date)} · {[leg.fromPlace, leg.toPlace].filter(Boolean).join(' → ') || '–'}
            </span>
            <button type="button" className="btn small" onClick={() => setEdit(leg)}>
              {t('review.editDay')}
            </button>
          </li>
        ))}
      </ul>
      {edit && <LegSheet store={store} leg={edit} notify={notify} onClose={() => setEdit(null)} />}
    </div>
  )
}

/** Vaste checklists bij deze soort trip (safety briefing, check-in en check-out, paklijst), met voortgang. */
function TripChecklists({ store, notify, trip, type, heading: Heading }: { store: Store; notify: Notify; trip: Trip; type: WeekType; heading: 'h2' | 'h3' }) {
  const lang = useLang()
  const lists = checklistsFor(effectiveChecklists(useCollection(store, 'checklists.json.enc')), type)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = lists.find((l) => l.id === openId)
  const inFold = useInFold()
  return (
    <div className="section">
      {!inFold && <Heading>{t('checklist.section')}</Heading>}
      <ul className="rows">
        {lists.map((list) => {
          const done = checkedItems(trip, list).size
          return (
            <li key={list.id}>
              <button className="row-button" onClick={() => setOpenId(list.id)}>
                <Icon icon={ListChecks} />
                <span className="row-main">
                  <span>{localized(list.title, lang)}</span>
                </span>
                <span className={`row-value small${done === list.items.length && done > 0 ? ' positive' : ''}`}>{t('checklist.count', { done, n: list.items.length })}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <NewChecklistButton onAdd={() => void checklistToevoegen(store, t('checklist.newTitle'), type).then(({ result }) => setOpenId(result.id))} />
      {open && <ChecklistSheet store={store} trip={trip} list={open} notify={notify} onClose={() => setOpenId(null)} />}
    </div>
  )
}

/** Notities en terugblik: de notitie, en na afronden het cijfer, de zin en de review van gasten. */
function Review({ trip, heading: Heading }: { trip: Trip; heading: 'h2' | 'h3' }) {
  const review = trip.review
  const inFold = useInFold()
  if (!trip.note && !review) return null
  return (
    <div className="section stack-sm">
      {!inFold && <Heading>{t('period.notes')}</Heading>}
      {trip.note && <p className="note-text">{trip.note}</p>}
      {review?.rating !== undefined && <p>{t('period.rating', { n: review.rating })}</p>}
      {review?.lesson && <p className="muted">{review.lesson}</p>}
      {review?.score !== undefined && <p className="muted small">{t('period.score', { score: review.score })}</p>}
      {(review?.quotes ?? []).map((q, i) => (
        <blockquote key={i} className="muted small">
          {q}
        </blockquote>
      ))}
    </div>
  )
}
