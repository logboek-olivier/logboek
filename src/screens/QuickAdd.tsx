import { CalendarPlus, Coins, MapPin, Receipt, ReceiptText, Sailboat, Zap } from 'lucide-react'
import { TripForm } from '../components/QuickTrip'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import { NoteField } from '../components/NoteField'
import { SessionForm, SkillSheet } from '../components/GoalSheets'
import { MapSheet } from '../components/MapSheet'
import { TipFromPicker } from '../components/TipFromPicker'
import { ClaimForm } from '../components/Claims'
import { useIsDemo } from '../components/DemoBar'
import { draftTotal, EMPTY_TIP, formatAmountInput, tipFromDraft, totalWhenLeavingSplit, type TipDraft } from '../model/tip-draft'
import { formatNm, formatNumber } from '../format'
import { defaultFromPlace, findPlace, knownPlaceNames, mergeCandidates, nearestKnownPlace, placeKey, placeUses, similarKnown, suggestDistance } from '../model/places'
import { MergeProposal } from './Places'
import { plannedFor } from '../model/routes'
import { estimateWater, type WaterEstimate } from '../model/estimate'
import { kindLabel, roleLabel } from '../i18n/labels'
import { BelongsTo, useBelongsTo, usePeriods } from '../components/BelongsTo'
import { SpreadFields, choiceFromDraft, draftFromSpread, type SpreadDraft } from '../components/SpreadFields'
import { potsOf } from '../model/spread'
import { kindForCategory } from '../model/expenses'
import { useCollection } from '../components/useCollection'
import { defaultTripName } from '../model/trip-name'
import { active, compareLegs, summarizeTrips, tripForDate } from '../model/derive'
import { salaryOf, salaryStatus, type MoneyLink } from '../domain/geldmodel'
import { TripPickerField } from '../components/TripPicker'
import { TripSalarySheet } from '../components/MoneyPath'
import { parseNonNegative } from '../model/edit'
import { currentSettings, defaultCurrency } from '../model/settings'
import { activeWeek, roleForType } from '../model/weeks'
import { placeLeg } from '../model/leg-trip'
import { PlacementHint } from '../components/PlacementHint'
import { CURRENCIES, INCOME_KIND_LIST, ROLES, type AddTab, type Currency, type Settings, type CostCategory, COST_CATEGORIES, type Water, type Leg, type Role, type IncomeKind, type Trip } from '../model/types'
import type { Store } from '../storage/store'
import type { Notify } from '../components/EditSheets'
import { t } from '../i18n'
import { dagLoggen } from '../domain/dagen'
import { geldToevoegen, uitgaveToevoegen } from '../domain/geld'
import type { NewMoney } from '../domain/geld'
import { parseAmount } from '../basis/bedrag'
import { addDays, todayIso } from '../basis/datum'
import { sourceForOrganisation, sourceForPeriod } from '../basis/organisatie'

// Snel toevoegen: Dag · Inkomsten · Uitgave, opent op Dag. Bij Dag staan alle velden in beeld, voorgevuld met de vorige
// bestemming en de laatst gebruikte boot, rol en week; niets is verplicht. Opslaan = één tik.

/** Korte trilling als bevestiging van opslaan; stil als het apparaat het niet kan. */
function confirmVibration() {
  try {
    navigator.vibrate?.(30)
  } catch {
    // Niet beschikbaar.
  }
}

/** Voorinvulling vanuit een ander scherm, bijvoorbeeld "Dag toevoegen" bij een trip. */
export interface AddInit {
  date: string
  tripId?: string
  /** Geplande etappe ("Aanpassen" op Vandaag). */
  from?: string
  to?: string
}

export function QuickAdd({ store, onDone, init, notify, tab: initialTab = 'dag' }: { store: Store; onDone: (message: string) => void; init?: AddInit; notify: Notify; tab?: AddTab }) {
  const [tab, setTab] = useState<AddTab>(initialTab)
  // De demo heeft geen kluis: daar geen declaraties (het bonnetje staat in de kluis).
  const demo = useIsDemo()
  const tabs: AddTab[] = demo ? ['trip', 'dag', 'inkomsten', 'uitgave', 'skill'] : ['trip', 'dag', 'inkomsten', 'uitgave', 'declaratie', 'skill']
  const choose = (next: AddTab) => setTab(next)
  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('nav.add')}</h1>
      </header>
      <div className="segments add-tabs" role="tablist">
        {tabs.map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`segment${tab === id ? ' active' : ''}`}
            onClick={() => choose(id)}
          >
            <Icon icon={id === 'trip' ? CalendarPlus : id === 'inkomsten' ? Coins : id === 'uitgave' ? Receipt : id === 'declaratie' ? ReceiptText : id === 'skill' ? Zap : Sailboat} />
            {t(id === 'trip' ? 'quick.tabTrip' : id === 'inkomsten' ? 'quick.tabIncome' : id === 'uitgave' ? 'quick.tabExpense' : id === 'declaratie' ? 'quick.tabClaim' : id === 'skill' ? 'quick.tabSkill' : 'quick.tabDay')}
          </button>
        ))}
      </div>
      {tab === 'trip' && <TripForm store={store} onDone={onDone} />}
      {tab === 'dag' && <DayForm store={store} onDone={onDone} init={init} notify={notify} />}
      {tab === 'inkomsten' && <IncomeForm store={store} onDone={onDone} />}
      {tab === 'uitgave' && <CostForm store={store} onDone={onDone} />}
      {tab === 'skill' && <SkillTab store={store} onDone={onDone} notify={notify} />}
      {tab === 'declaratie' && !demo && <ClaimForm store={store} onDone={onDone} />}
    </section>
  )
}

/**
 * Toevoegen → Skill: één sessie bij een skill of één meting bij een doel (wat, minuten of waarde, datum = vandaag).
 * Zonder skills of meetdoelen eerst "Skill toevoegen" (met voorstellen zoals kitesurfen en adem inhouden).
 */
function SkillTab({ store, onDone, notify }: { store: Store; onDone: (message: string) => void; notify: Notify }) {
  const skills = useCollection(store, 'skills.json.enc').filter((s) => !s.deletedAt)
  const goals = useCollection(store, 'goals.json.enc').filter((g) => !g.deletedAt && g.kind === 'meting')
  const [adding, setAdding] = useState(false)
  return (
    <>
      {skills.length === 0 && goals.length === 0 ? (
        <p className="muted">{t('goals.quickEmpty')}</p>
      ) : (
        <SessionForm store={store} notify={notify} onDone={onDone} />
      )}
      <button type="button" className="btn" onClick={() => setAdding(true)}>
        <Icon icon={Zap} />
        {t('goals.newSkill')}
      </button>
      {adding && <SkillSheet store={store} skill={null} notify={notify} onClose={() => setAdding(false)} />}
    </>
  )
}

function useDefaults(store: Store) {
  const settings = currentSettings(useCollection(store, 'settings.json.enc'))
  const trips = useCollection(store, 'trips.json.enc')
  const legs = useCollection(store, 'legs.json.enc')
  return { settings, trips, legs }
}

async function saveTransaction(
  store: Store,
  fields: NewMoney,
  remember: Partial<Pick<Settings, 'lastIncomeKind' | 'lastCostKind' | 'lastCostCategory'>>,
  /** De gekozen trip; leeg = geen trip (ook als Olivier zelf "Geen trip" koos). */
  tripId: string,
) {
  await geldToevoegen(store, fields, tripId || null, remember)
  confirmVibration()
}

/**
 * Waar nieuw inkomen bij hoort: standaard de tocht waarin de datum valt (anders de lopende tocht, anders de laatste tocht
 * die vóór de datum begon); verandert de datum en heeft Olivier zelf niets gekozen, dan volgt de tocht mee. Kiezen gaat
 * met de tochtkiezer (alle tochten, een eerder seizoen of geen tocht).
 */
function useMoneyLink(store: Store, date: string, preset?: string) {
  const { settings, trips, legs } = useDefaults(store)
  const running = activeWeek(trips, settings, date)
  const byDate = tripForDate(trips, legs, date)
  const nearest = useMemo(() => {
    const dated = active(trips).filter((trip) => trip.startDate)
    const before = dated.filter((trip) => trip.startDate! <= date).sort((a, b) => (a.startDate! < b.startDate! ? 1 : -1))[0]
    return before ?? dated.sort((a, b) => (a.startDate! < b.startDate! ? -1 : 1))[0] ?? active(trips)[0]
  }, [trips, date])
  const fallback = byDate ?? running ?? nearest
  const [chosen, setChosen] = useState<MoneyLink | null>(preset ? { kind: 'tocht', tripId: preset } : null)
  const link: MoneyLink = chosen ?? (fallback ? { kind: 'tocht', tripId: fallback.id } : { kind: 'geen' })
  return { link, setLink: setChosen, trips }
}

/** Voor een gekozen trip (vanaf de periodepagina): vandaag als die in de trip valt, anders de dichtstbijzijnde dag ervan. */
function dateIn(trips: readonly Trip[], tripId: string | undefined, today: string): string {
  const trip = tripId ? trips.find((x) => x.id === tripId) : undefined
  if (!trip?.startDate || !trip.endDate) return today
  return today < trip.startDate ? trip.startDate : today > trip.endDate ? trip.endDate : today
}

export function IncomeForm({ store, onDone, tripId: preset }: { store: Store; onDone: (message: string) => void; /** Vanaf de periodepagina: de trip staat al vast. */ tripId?: string }) {
  const { settings } = useDefaults(store)
  const [amount, setAmount] = useState('')
  const [kind, setKindState] = useState<IncomeKind>(settings.lastIncomeKind ?? 'fooi')
  // De valuta volgt de laatst gebruikte van deze soort (een fooi apart van ander inkomen), tot je er zelf een kiest.
  const currencyFor = (k: IncomeKind) => defaultCurrency(settings, k === 'fooi' ? 'fooi' : 'inkomen')
  const [currency, setCurrencyState] = useState<Currency>(() => currencyFor(settings.lastIncomeKind ?? 'fooi'))
  const [currencyChosen, setCurrencyChosen] = useState(false)
  const setCurrency = (c: Currency) => {
    setCurrencyChosen(true)
    setCurrencyState(c)
  }
  const setKind = (k: IncomeKind) => {
    setKindState(k)
    if (!currencyChosen) setCurrencyState(currencyFor(k))
  }
  const [date, setDate] = useState(() => dateIn(store.list('trips.json.enc'), preset, todayIso()))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const { link, setLink, trips } = useMoneyLink(store, date, preset)
  const tripId = link.kind === 'tocht' ? link.tripId : ''
  const trip = tripId ? trips.find((x) => x.id === tripId && x.deletedAt === null) : undefined
  // Precies één salaris per tocht: een salaris dat al binnen is, opent het bestaande in plaats van een tweede.
  const existingSalary = kind === 'loon' && tripId ? salaryOf(tripId, store.list('transactions.json.enc')) : undefined
  const salaryTaken = !!existingSalary && salaryStatus(existingSalary) === 'ontvangen'
  const [salarySheet, setSalarySheet] = useState(false)
  const tripOk = !salaryTaken
  // Fooi: van wie (deelnemers van de gekozen tocht); een andere tocht begint weer bij onbekend.
  const people = kind === 'fooi' ? (trip?.participants ?? []) : []
  const [tip, setTip] = useState<{ tripId: string; draft: TipDraft }>({ tripId, draft: EMPTY_TIP })
  const draft = tip.tripId === tripId ? tip.draft : EMPTY_TIP
  const total = people.length > 0 ? draftTotal(draft) : undefined
  const parsed = total !== undefined ? total : parseAmount(amount)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (parsed === null || !tripOk || busy) return
    setBusy(true)
    try {
      const tipFrom = people.length > 0 ? tipFromDraft(draft, people) : undefined
      // Geen bron meer in beeld: die volgt uit de organisatie van de tocht of het seizoen (oudere versies lezen hem nog).
      const source = link.kind === 'seizoen' ? sourceForOrganisation(link.season.org) : sourceForPeriod(trip)
      await saveTransaction(
        store,
        { date, kind, amount: parsed, currency, source, ...(link.kind === 'seizoen' ? { season: link.season } : {}), ...(note.trim() ? { note: note.trim().slice(0, 200) } : {}), ...(tipFrom ? { tipFrom } : {}) },
        { lastIncomeKind: kind },
        tripId,
      )
      onDone(t('toast.kindSaved', { kind: kindLabel(kind) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={(e) => void submit(e)}>
      <div className="amount-row">
        <label className="grow">
          {t('field.amount')}
          <input
            className="amount"
            inputMode="decimal"
            autoFocus
            enterKeyHint="done"
            autoComplete="off"
            placeholder={t('quick.amountPlaceholder')}
            value={total !== undefined ? (total === null ? '' : formatAmountInput(total)) : amount}
            readOnly={total !== undefined}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="currency">
          {t('field.currency')}
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="type-buttons" role="radiogroup" aria-label={t('field.kind')}>
        {INCOME_KIND_LIST.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={`chip${kind === k ? ' active' : ''}`} onClick={() => setKind(k)}>
            {kindLabel(k)}
          </button>
        ))}
      </div>
      <TripPickerField store={store} value={link} onChange={setLink} date={date} />
      {salaryTaken && trip && (
        <div className="notice stack-sm">
          <p className="small">{t('quick.salaryExists')}</p>
          <button type="button" className="btn small" onClick={() => setSalarySheet(true)}>
            {t('quick.openSalary')}
          </button>
        </div>
      )}
      {salarySheet && trip && <TripSalarySheet store={store} trip={trip} notify={(text) => onDone(text)} onClose={() => setSalarySheet(false)} />}
      {people.length > 0 && (
        <TipFromPicker
          participants={people}
          value={draft}
          currency={currency}
          onChange={(next) => {
            const kept = totalWhenLeavingSplit(draft, next)
            if (kept !== null) setAmount(formatAmountInput(kept))
            setTip({ tripId, draft: next })
          }}
        />
      )}
      <div className="two">
        <label>
          {t('field.date')}
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <NoteField label={t('field.note')} value={note} onChange={setNote} maxLength={200} />
      <button className="btn primary" type="submit" disabled={parsed === null || !date || !tripOk || busy}>
        {t('common.save')}
      </button>
    </form>
  )
}

/**
 * Uitgave: bedrag, soort, omschrijving en datum; daaronder "Hoort bij" met de periodes rond die datum (docs/PERIODEMODEL.md).
 * Opleiding en uitrusting zijn een investering in de zeilcarrière. Geen bron: die volgt uit de organisatie van de periode.
 */
export function CostForm({ store, onDone, tripId: preset }: { store: Store; onDone: (message: string) => void; /** Vanaf de periodepagina: de periode staat al vast. */ tripId?: string }) {
  const { settings } = useDefaults(store)
  const periods = usePeriods(store)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  // Soort (reizen, eten en drinken, verblijf, opleiding, uitrusting, overig), laatst gekozen; leert de kosten per dagsoort.
  // Vanaf een training (zelf leren): standaard opleiding (cursusgeld).
  const [category, setCategory] = useState<CostCategory>(() => (preset && periods.find((p) => p.id === preset)?.kind === 'training' ? 'opleiding' : (settings.lastCostCategory ?? 'overig')))
  // Een uitgave begint in de laatst gebruikte valuta van een uitgave (niet van een fooi), anders euro.
  const [currency, setCurrency] = useState<Currency>(defaultCurrency(settings, 'uitgave'))
  const [date, setDate] = useState(() => {
    const period = preset ? periods.find((p) => p.id === preset) : undefined
    const today = todayIso()
    return period?.start && period.end ? (today < period.start ? period.start : today > period.end ? period.end : today) : today
  })
  const [busy, setBusy] = useState(false)
  const parsed = parseAmount(amount)
  const belongs = useBelongsTo(store, date || todayIso(), category, preset)
  // Verdelen over weken (alleen overzicht, src/model/spread.ts); vanaf volgt de datum tot Olivier hem zelf kiest.
  const pots = potsOf(settings)
  const [spreadDraft, setSpreadDraft] = useState<SpreadDraft>(() => draftFromSpread(undefined, date, preset ? store.get('trips.json.enc').find((x) => x.id === preset) : undefined, category, pots))
  const [fromTouched, setFromTouched] = useState(false)
  // Een nieuw potje krijgt de soort van de uitgave, tot Olivier zelf een soort kiest.
  const [potCategoryTouched, setPotCategoryTouched] = useState(false)
  const shownDraft: SpreadDraft = { ...spreadDraft, ...(fromTouched ? {} : { from: date }), ...(potCategoryTouched ? {} : { category: draftFromSpread(undefined, date, undefined, category, []).category }) }
  const spreadValue = choiceFromDraft(shownDraft, pots)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (parsed === null || busy || !date || spreadValue === undefined) return
    setBusy(true)
    try {
      // Een uitgave zonder periode bestaat niet: zo nodig eerst de periode thuis of vrij op die dag.
      const kind = kindForCategory(category)
      const choice = choiceFromDraft(shownDraft, pots)
      if (!choice) return
      await uitgaveToevoegen(
        store,
        belongs.current,
        { date, kind, amount: parsed, currency, ...(note.trim() ? { note: note.trim() } : {}), category, ...(choice.spread ? { spread: choice.spread } : {}), ...(choice.potId && !choice.newPot ? { potId: choice.potId } : {}) },
        { lastCostKind: kind === 'investering' ? 'investering' : 'kosten', lastCostCategory: category },
        choice.newPot,
      )
      confirmVibration()
      onDone(t('toast.kindSaved', { kind: kindLabel(kind) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={(e) => void submit(e)}>
      <div className="amount-row">
        <label className="grow">
          {t('field.amount')}
          <input
            className="amount"
            inputMode="decimal"
            autoFocus
            enterKeyHint="done"
            autoComplete="off"
            placeholder={t('quick.amountPlaceholder')}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="currency">
          {t('field.currency')}
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="type-buttons" role="radiogroup" aria-label={t('costs.category')}>
        {COST_CATEGORIES.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={category === c} className={`chip${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>
            {t(`costCategory.${c}`)}
          </button>
        ))}
      </div>
      <label>
        {t('field.description')}
        <input type="text" autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label>
        {t('field.date')}
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <BelongsTo store={store} options={belongs.options} value={belongs.key} onChange={belongs.choose} />
      <SpreadFields
        store={store}
        value={shownDraft}
        onChange={(next) => {
          if (next.from !== shownDraft.from) setFromTouched(true)
          if (next.category !== shownDraft.category) setPotCategoryTouched(true)
          setSpreadDraft(next)
        }}
        amount={parsed}
        currency={currency}
      />
      <button className="btn primary" type="submit" disabled={parsed === null || !date || busy || spreadValue === undefined}>
        {t('common.save')}
      </button>
    </form>
  )
}

/** Plaatsveld: typen met suggesties uit eerdere plaatsen, of kiezen op de kaart. */
function PlaceField({ label, value, onChange, onMap, autoFocus = false }: { label: string; value: string; onChange: (v: string) => void; onMap: () => void; autoFocus?: boolean }) {
  return (
    <div className="place-field">
      <label>
        {label}
        <input type="text" autoFocus={autoFocus} autoComplete="off" list="plaatsen" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      <button type="button" className="btn icon" aria-label={t('map.open', { field: label })} onClick={onMap}>
        <Icon icon={MapPin} />
      </button>
    </div>
  )
}

function waterOf(leg: Leg | undefined): Water {
  if (!leg) return 'zee'
  if (leg.nmTidal > 0) return 'getij'
  if (leg.nmInland > 0 && leg.nmSea === 0) return 'binnen'
  return 'zee'
}

function DayForm({ store, onDone, init, notify }: { store: Store; onDone: (message: string) => void; init?: AddInit; notify: Notify }) {
  const { settings, trips, legs } = useDefaults(store)
  const today = todayIso()
  const lastLeg = useMemo(() => [...active(legs)].sort(compareLegs).at(-1), [legs])
  // Weken om uit te kiezen: nieuwste eerst (op laatste dag), daarna weken zonder dagen.
  const weeks = useMemo(() => {
    const withDays = summarizeTrips(trips, legs).map((s) => s.trip)
    const empty = active(trips).filter((trip) => !withDays.some((w) => w.id === trip.id))
    const list = [...empty, ...withDays].slice(0, 12)
    const running = activeWeek(trips, settings)
    return running && !list.some((w) => w.id === running.id) ? [running, ...list] : list
  }, [trips, legs, settings])
  const lastTrip = useMemo(() => {
    const id = lastLeg?.tripId ?? settings.lastTripId
    return active(trips).find((trip) => trip.id === id)
  }, [trips, lastLeg, settings.lastTripId])
  // De lopende week gaat voor; anders dezelfde week als de vorige dag kort geleden was; anders een nieuwe week.
  const requested = init?.tripId ? active(trips).find((trip) => trip.id === init.tripId) : undefined
  const current = requested ?? activeWeek(trips, settings)
  const sameTripDefault = !!lastTrip && !!lastLeg && lastLeg.date >= addDays(today, -3)
  // Een dag hoort bij de trip van zijn datum (docs/PERIODEMODEL.md): de lopende of meegegeven trip alleen als de datum
  // erin valt, of hoogstens drie dagen ernaast (dan staat er "Opslaan verlengt …" en verlengt de tik op Opslaan hem).
  const defaultTripId = placeLeg(trips, legs, current?.id ?? (sameTripDefault && lastTrip ? lastTrip.id : null), init?.date ?? today).tripId ?? NEW_WEEK
  // Van: de vorige bestemming binnen deze trip; de eerste dag van een trip begint op de basis van de boot.
  const startDate = init?.date ?? today
  // Een geplande etappe van die dag (route-sjabloon of vorige trip) vult van en naar voor.
  const planned = plannedFor(current ?? null, legs, startDate)
  // Nooit een plaats uit een andere trip: vorige Naar in deze trip, anders de basis, anders via GPS (hieronder).
  const defaultFrom = init?.from ?? planned?.from ?? defaultFromPlace(legs, active(trips).find((x) => x.id === defaultTripId), startDate)
  const weekRole = (trip: Trip | undefined) => (trip?.type ? roleForType(trip.type) : null)

  const [date, setDate] = useState(startDate)
  const [fromPlace, setFromPlaceState] = useState(defaultFrom)
  // Zelf getypt of gekozen: dan volgt Van niet meer de trip, de datum of de GPS.
  const [fromTouched, setFromTouched] = useState(!!init?.from)
  const setFromPlace = (value: string) => {
    setFromTouched(true)
    setFromPlaceState(value)
  }
  const [toPlace, setToPlace] = useState(init?.to ?? planned?.to ?? '')
  const [nm, setNm] = useState('')
  const [nmTouched, setNmTouched] = useState(false)
  const [mapFor, setMapFor] = useState<'from' | 'to' | null>(null)
  const places = useCollection(store, 'places.json.enc')
  const placeNames = useMemo(() => knownPlaceNames(legs, places), [legs, places])
  // Spelvarianten: "Bedoel je …?" bij een nieuwe naam, en een voorstel om bekende varianten samen te voegen.
  const uses = useMemo(() => placeUses(legs, places), [legs, places])
  const merges = useMemo(() => mergeCandidates(uses), [uses])
  const routeMerge = merges.find((c) => [c.into, ...c.others].some((u) => u.key === placeKey(fromPlace) || u.key === placeKey(toPlace)))
  const fromAlike = similarKnown(uses, fromPlace)
  const toAlike = similarKnown(uses, toPlace)
  // Voorstel uit wat Olivier echt gevaren heeft: gemiddelde van de laatste vijf keer deze route.
  const suggestion = useMemo(() => suggestDistance(legs, fromPlace, toPlace), [legs, fromPlace, toPlace])
  // Geen eerdere keren: de waterroute om land heen maal de persoonlijke factor (nooit hemelsbreed).
  const fromPoint = findPlace(places, fromPlace)
  const toPoint = findPlace(places, toPlace)
  const [estimate, setEstimate] = useState<WaterEstimate | null>(null)
  useEffect(() => {
    setEstimate(null)
    if (suggestion || !fromPoint || !toPoint || fromPoint.id === toPoint.id) return
    let active = true
    void estimateWater(fromPoint, toPoint, legs, places).then((e) => active && setEstimate(e))
    return () => {
      active = false
    }
  }, [suggestion, fromPoint?.id, fromPoint?.lat, fromPoint?.lon, toPoint?.id, toPoint?.lat, toPoint?.lon, legs])
  useEffect(() => {
    if (!nmTouched) setNm(suggestion ? formatNumber(suggestion.nm) : estimate ? formatNumber(estimate.nm) : '')
  }, [suggestion, estimate, nmTouched])
  const [water, setWater] = useState<Water>(settings.lastWater ?? waterOf(lastLeg))
  const [nightHours, setNightHours] = useState('')
  const [wind, setWind] = useState('')
  const [boat, setBoat] = useState(current?.boat || settings.lastBoat || lastLeg?.boat || '')
  const [role, setRole] = useState<Role>(weekRole(current ?? undefined) ?? settings.lastRole)
  const [tripId, setTripId] = useState<string>(defaultTripId)
  // Zelf een trip gekozen: die houdt de dag (een trip die zijn dagen volgt, groeit mee); anders volgt de trip de datum.
  const [tripTouched, setTripTouched] = useState(false)
  // Waar de dag terechtkomt met deze trip en datum (verlengen, of een andere trip als de datum erbuiten valt).
  const placement = placeLeg(trips, legs, tripId === NEW_WEEK ? null : tripId, date || today, tripTouched)

  /** Andere week gekozen: boot en rol volgen die week als die ze heeft; Van ook, zolang Olivier hem niet zelf koos. */
  function chooseWeek(id: string, forDate: string = date) {
    setTripId(id)
    const trip = trips.find((w) => w.id === id)
    if (!fromTouched) setFromPlaceState(defaultFromPlace(legs, trip, forDate))
    if (trip?.boat) setBoat(trip.boat)
    const r = weekRole(trip)
    if (r) setRole(r)
  }
  // Geen vorige dag in deze trip en geen basis: de dichtstbijzijnde bekende plaats via GPS (alleen als die dichtbij is).
  useEffect(() => {
    if (fromTouched || fromPlace.trim() || !('geolocation' in navigator)) return
    let live = true
    const locate = () =>
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const near = nearestKnownPlace(store.list('places.json.enc'), { lat: pos.coords.latitude, lon: pos.coords.longitude }, GPS_FROM_NM)
          if (live && near) setFromPlaceState((current) => current || near.name)
        },
        () => undefined,
        { maximumAge: 10 * 60_000, timeout: 10_000 },
      )
    // Niet opnieuw om toestemming vragen als Olivier die weigerde.
    void (navigator.permissions?.query({ name: 'geolocation' as PermissionName }) ?? Promise.resolve(null))
      .then((status) => {
        if (live && status?.state !== 'denied') locate()
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [tripId])
  const [tripName, setTripName] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  const nmValue = parseNonNegative(nm)
  const night = parseNonNegative(nightHours)
  // Niets is verplicht: leeg = 0 of leeg, een dag zonder plaats krijgt "Onvolledig". Alleen onleesbare getallen wachten.
  const ok = nmValue !== null && night !== null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ok || busy) return
    setBusy(true)
    try {
      const day = date || today
      await dagLoggen(store, {
        date: day,
        tripId: tripId === NEW_WEEK ? null : tripId,
        explicit: tripTouched,
        newTripName: tripName.trim() || defaultTripName(boat.trim() || t('field.trip'), day),
        fromPlace,
        toPlace,
        role,
        boat,
        water,
        nm: nmValue!,
        nightHours: night!,
        wind,
        notes,
      })
      confirmVibration()
      onDone(t('toast.daySaved'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <form className="stack day-form" onSubmit={(e) => void submit(e)}>
        <div className="two">
          <label>
            {t('field.date')}
            <input
              type="date"
              value={date}
              max={addDays(today, 1)}
              onChange={(e) => {
                const next = e.target.value || today
                setDate(e.target.value)
                // Een andere datum: de trip van die datum (een vergeten dag in een eerdere trip komt in die trip, niet in
                // een nieuwe of in een trip waar de datum buiten valt).
                const id = placeLeg(trips, legs, tripId === NEW_WEEK ? null : tripId, next, tripTouched).tripId ?? NEW_WEEK
                if (id !== tripId) chooseWeek(id, next)
                else if (!fromTouched) setFromPlaceState(defaultFromPlace(legs, trips.find((w) => w.id === tripId), next))
              }}
            />
          </label>
          <PlaceField label={t('field.from')} value={fromPlace} onChange={setFromPlace} onMap={() => setMapFor('from')} />
        </div>
        <div className="two">
          <PlaceField label={t('field.to')} value={toPlace} onChange={setToPlace} onMap={() => setMapFor('to')} autoFocus />
          <label>
            {t('field.nm')}
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={nm}
              onChange={(e) => {
                setNm(e.target.value)
                setNmTouched(true)
              }}
            />
          </label>
        </div>
        <datalist id="plaatsen">
          {placeNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {suggestion ? (
          <p className="muted small route-hint">{t('route.average', { nm: formatNm(suggestion.nm), n: suggestion.count })}</p>
        ) : estimate ? (
          <p className="muted small route-hint">{t('route.water', { nm: formatNumber(estimate.nm), water: formatNumber(estimate.water), factor: formatNumber(estimate.factor) })}</p>
        ) : null}
        {fromAlike && (
          <p className="muted small">
            {t('places.didYouMean', { name: fromAlike.name })}{' '}
            <button type="button" className="btn link inline" onClick={() => setFromPlace(fromAlike.name)}>
              {t('places.use', { name: fromAlike.name })}
            </button>
          </p>
        )}
        {toAlike && (
          <p className="muted small">
            {t('places.didYouMean', { name: toAlike.name })}{' '}
            <button type="button" className="btn link inline" onClick={() => setToPlace(toAlike.name)}>
              {t('places.use', { name: toAlike.name })}
            </button>
          </p>
        )}
        {routeMerge && <MergeProposal store={store} candidate={routeMerge} notify={notify} />}
        <div className="segments small" role="radiogroup" aria-label={t('field.water')}>
          {(['zee', 'getij', 'binnen'] as Water[]).map((w) => (
            <button
              key={w}
              type="button"
              role="radio"
              aria-checked={water === w}
              className={`segment${water === w ? ' active' : ''}`}
              onClick={() => setWater(w)}
            >
              {t(w === 'zee' ? 'water.seaTab' : w === 'getij' ? 'water.tidalTab' : 'water.inlandTab')}
            </button>
          ))}
        </div>
        <div className="two">
          <label>
            {t('field.nightHours')}
            <input inputMode="decimal" autoComplete="off" placeholder="0" value={nightHours} onChange={(e) => setNightHours(e.target.value)} />
          </label>
          <label>
            {t('field.wind')}
            <input type="text" autoComplete="off" placeholder="3-4" value={wind} onChange={(e) => setWind(e.target.value)} />
          </label>
        </div>
        <div className="two">
          <label>
            {t('field.boat')}
            <input type="text" autoComplete="off" value={boat} onChange={(e) => setBoat(e.target.value)} />
          </label>
          <label>
            {t('field.role')}
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          {t('field.week')}
          <select
            value={tripId}
            onChange={(e) => {
              setTripTouched(true)
              chooseWeek(e.target.value)
            }}
          >
            <option value={NEW_WEEK}>{t('quick.newWeek')}</option>
            {[...(weeks.some((w) => w.id === tripId) ? [] : trips.filter((w) => w.id === tripId)), ...weeks].map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <PlacementHint trips={trips} placement={placement} chosenId={tripId === NEW_WEEK ? null : tripId} date={date || today} />
        {tripId === NEW_WEEK && (
          <label>
            {t('field.weekName')}
            <input
              type="text"
              autoComplete="off"
              placeholder={defaultTripName(boat.trim() || t('field.boat'), date)}
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
            />
          </label>
        )}
        <NoteField label={t('field.note')} value={notes} onChange={setNotes} maxLength={2000} />
        <button className="btn primary" type="submit" disabled={!ok || busy}>
          {t('common.save')}
        </button>
      </form>
      {mapFor && (
        <MapSheet
          store={store}
          title={t(mapFor === 'from' ? 'map.titleFrom' : 'map.titleTo')}
          name={mapFor === 'from' ? fromPlace : toPlace}
          around={mapFor === 'from' ? [toPlace, current?.base ?? ''] : [fromPlace, current?.base ?? '']}
          routeFrom={mapFor === 'from' ? toPlace : fromPlace}
          onChoose={(name) => {
            if (mapFor === 'from') setFromPlace(name)
            else setToPlace(name)
            setMapFor(null)
          }}
          onClose={() => setMapFor(null)}
        />
      )}
    </>
  )
}

/** Van via GPS: alleen een bekende plaats binnen deze afstand. */
const GPS_FROM_NM = 15
const NEW_WEEK = '__nieuw__'
