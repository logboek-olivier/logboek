import { tripOrganisation } from '../basis/organisatie'
import { round2 } from '../basis/bedrag'
import { active } from './derive'
import { eurOf } from './money'
import { addSums, addTo, emptySum, type MoneySum } from './money-path'
import type { Leg, Spread, Transaction, Trip } from './types'
import { tripWeeks, weekView } from './weeks'

// Kosten verdelen over weken (december 2026, idee van Olivier): alleen een overzicht, geen boeking. Een uitgave blijft
// staan op de dag en bij de periode waar hij betaald is (de trainingsweek staat gewoon in de min); niets verandert aan
// het saldo, de totalen, de agenda of de statistieken. Bij een uitgave staat optioneel over welke weken hij verdeeld
// wordt (`Transaction.spread`): de werk- en trainingsweken bij één organisatie, of alle weken op het water, vanaf een datum en
// eventueel tot een datum. Gedaan én gepland tellen mee (wat gepland staat, gaat Olivier doen), dus het aandeel per week
// wordt kleiner zodra er weken bij komen: $750 verzekering over 15 geplande weken is $50 per week, over 30 weken $25.
// Elk aandeel wordt steeds opnieuw uitgerekend en nooit opgeslagen.

/** Een periode op het water die meetelt, met het aantal weken (ISO-weken met minstens vier dagen, minstens 1). */
export interface SpreadWeek {
  trip: Trip
  start: string
  end: string
  weeks: number
  /** Begint na vandaag: nog gepland. */
  planned: boolean
}

export interface SpreadCost {
  tx: Transaction
  spread: Spread
  /** Het bedrag in euro (de koers van de betaaldag zoals overal), of null zonder koers. */
  eur: number | null
  over: SpreadWeek[]
  /** Alle weken samen (gedaan en gepland). */
  weeks: number
  /** Waarvan al begonnen (tot en met vandaag). */
  weeksDone: number
  /** Het bedrag per week, in de valuta van de uitgave en in euro (null zonder koers); null zonder weken. */
  perWeek: number | null
  perWeekEur: number | null
}

/** Is dit een uitgave die verdeeld kan worden? Niet een declaratie (dat geld komt terug) en geen geboekte vaste last. */
export function canSpread(tx: Pick<Transaction, 'kind' | 'claimId' | 'fixedCostId'>): boolean {
  return (tx.kind === 'kosten' || tx.kind === 'investering') && !tx.claimId && !tx.fixedCostId
}

/** Een geldige verdeling: een datum vanaf, en een einddatum die niet voor het begin ligt. */
export function validSpread(spread: Spread | undefined): spread is Spread {
  if (!spread || typeof spread !== 'object') return false
  if (typeof spread.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(spread.from)) return false
  if (spread.to !== undefined && (typeof spread.to !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(spread.to) || spread.to < spread.from)) return false
  return spread.org === undefined || typeof spread.org === 'string'
}

/**
 * De weken waarover een uitgave verdeeld wordt: elke periode op het water die eindigt op of na `from` (dus ook de week
 * waarin betaald is) en begint op of voor `to`; met een organisatie de werk- en trainingsweken bij die organisatie
 * (ook uit de naam, zoals de teller: de trainingsweek draagt zelf ook een deel), zonder
 * organisatie alle weken op het water (werk, training en plezier). Een trip zonder datums telt niet.
 */
export function spreadWeeks(spread: Spread, trips: readonly Trip[], legs: readonly Leg[], today: string): SpreadWeek[] {
  const out: SpreadWeek[] = []
  for (const trip of active(trips)) {
    const view = weekView(trip, legs)
    const start = view.startDate
    const end = view.endDate
    if (!start || !end) continue
    if (end < spread.from || (spread.to && start > spread.to)) continue
    if (spread.org) {
      if (view.kind !== 'werk' && view.kind !== 'training') continue
      if ((tripOrganisation(trip) ?? trip.organisation) !== spread.org) continue
    }
    out.push({ trip, start, end, weeks: Math.max(1, tripWeeks(start, end).length), planned: start > today })
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.trip.id.localeCompare(b.trip.id))
}

/** Alle verdeelde uitgaven met hun weken en het bedrag per week, nieuwste betaling eerst. */
export function spreadCosts(transactions: readonly Transaction[], trips: readonly Trip[], legs: readonly Leg[], today: string): SpreadCost[] {
  const out: SpreadCost[] = []
  for (const tx of active(transactions)) {
    if (!canSpread(tx) || !validSpread(tx.spread)) continue
    const over = spreadWeeks(tx.spread, trips, legs, today)
    const weeks = over.reduce((n, w) => n + w.weeks, 0)
    const weeksDone = over.filter((w) => !w.planned).reduce((n, w) => n + w.weeks, 0)
    const eur = eurOf(tx)
    out.push({
      tx,
      spread: tx.spread,
      eur,
      over,
      weeks,
      weeksDone,
      perWeek: weeks > 0 ? round2(tx.amount / weeks) : null,
      perWeekEur: weeks > 0 && eur !== null ? round2(eur / weeks) : null,
    })
  }
  return out.sort((a, b) => b.tx.date.localeCompare(a.tx.date) || a.tx.id.localeCompare(b.tx.id))
}

/** Het aandeel van één verdeelde uitgave in één trip. */
export interface SpreadShare {
  cost: SpreadCost
  /** Weken van deze trip. */
  weeks: number
  amount: number
  /** null zonder koers. */
  eur: number | null
}

export interface TripTrueCost {
  /** Verdeelde uitgaven die bij deze trip betaald zijn: die worden voor het overzicht eruit gehaald. */
  paidHere: SpreadCost[]
  paidHereSum: MoneySum
  /** Het aandeel van elke verdeelde uitgave waar deze trip onder valt. */
  shares: SpreadShare[]
  sharesSum: MoneySum
  /** Resultaat van de trip + wat hier verdeeld betaald is − de aandelen: wat de week eigenlijk opleverde. */
  trueResult: MoneySum
}

/**
 * Het eigenlijke resultaat van een trip: het resultaat (de som van zijn transacties) zonder de verdeelde uitgaven die
 * hier betaald zijn, en met zijn aandeel in alle verdeelde uitgaven. Alleen een overzicht: niets wordt opgeslagen.
 * Het aandeel is precies bedrag × weken van de trip ÷ alle weken (in centen afgerond), zodat de aandelen van alle weken
 * samen het bedrag zijn (op afronding na).
 */
export function tripTrueCost(trip: Pick<Trip, 'id'>, result: MoneySum, costs: readonly SpreadCost[]): TripTrueCost {
  const paidHere = costs.filter((c) => c.tx.tripId === trip.id)
  const paidHereSum = emptySum()
  for (const c of paidHere) addTo(paidHereSum, c.tx.amount, c.tx.currency, c.eur)
  const shares: SpreadShare[] = []
  const sharesSum = emptySum()
  for (const cost of costs) {
    const week = cost.over.find((w) => w.trip.id === trip.id)
    if (!week || cost.weeks === 0) continue
    const amount = round2((cost.tx.amount * week.weeks) / cost.weeks)
    const eur = cost.eur === null ? null : round2((cost.eur * week.weeks) / cost.weeks)
    shares.push({ cost, weeks: week.weeks, amount, eur })
    addTo(sharesSum, amount, cost.tx.currency, eur)
  }
  const trueResult = emptySum()
  addSums(trueResult, result)
  addSums(trueResult, paidHereSum)
  addSums(trueResult, sharesSum, -1)
  return { paidHere, paidHereSum, shares, sharesSum, trueResult }
}

/** Hoort deze trip bij een verdeelde uitgave (hier betaald, of een van de weken)? Dan toont hij zijn eigenlijke kosten. */
export function touchesSpread(tripId: string, costs: readonly SpreadCost[]): boolean {
  return costs.some((c) => c.tx.tripId === tripId || c.over.some((w) => w.trip.id === tripId))
}
