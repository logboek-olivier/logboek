import { tripOrganisation } from '../basis/organisatie'
import { round2 } from '../basis/bedrag'
import { active } from './derive'
import { eurOf } from './money'
import { addSums, addTo, emptySum, type MoneySum } from './money-path'
import type { CostPot, Currency, Leg, PotCategory, Settings, Spread, Transaction, Trip } from './types'
import { tripWeeks, weekView } from './weeks'

// Kosten verdelen over weken (december 2026, idee van Olivier): alleen een overzicht, geen boeking. Een uitgave blijft
// staan op de dag en bij de periode waar hij betaald is (de trainingsweek staat gewoon in de min); niets verandert aan
// het saldo, de totalen, de agenda of de statistieken. Een uitgave wordt verdeeld op zichzelf (`Transaction.spread`) of
// in een potje (`Transaction.potId`, de potjes in `Settings.costPots`): de cursus, alle Ubers en het hotel van een
// Yachtmaster-week samen, of Navionics en ander gereedschap, als één bedrag over de weken. Over welke weken: de werk- en
// trainingsweken bij één organisatie, of alle weken op het water, vanaf een datum en eventueel tot een datum. Gedaan én
// gepland tellen mee (wat gepland staat, gaat Olivier doen), dus het aandeel per week wordt kleiner zodra er weken bij
// komen: $750 verzekering over 15 geplande weken is $50 per week, over 30 weken $25. Elk aandeel wordt steeds opnieuw
// uitgerekend en nooit opgeslagen.

export const POT_CATEGORIES: readonly PotCategory[] = ['training', 'reizen', 'uitrusting', 'overig']

/** Een periode op het water die meetelt, met het aantal weken (ISO-weken met minstens vier dagen, minstens 1). */
export interface SpreadWeek {
  trip: Trip
  start: string
  end: string
  weeks: number
  /** Begint na vandaag: nog gepland. */
  planned: boolean
}

/** Eén verdeeld bedrag: een losse uitgave of een potje met zijn uitgaven. */
export interface SpreadCost {
  /** Het id van de uitgave, of `pot:<id>` voor een potje. */
  key: string
  /** Een losse verdeelde uitgave. */
  tx?: Transaction
  /** Een potje. */
  pot?: CostPot
  /** De uitgaven: bij een losse uitgave alleen die, bij een potje alles wat erin zit (oudste eerst). */
  members: Transaction[]
  category: PotCategory
  spread: Spread
  /** Het totaal: in euro (met de koers van elke betaaldag), zonder koers apart per valuta. */
  total: MoneySum
  over: SpreadWeek[]
  /** Alle weken samen (gedaan en gepland). */
  weeks: number
  /** Waarvan al begonnen (tot en met vandaag). */
  weeksDone: number
  /** Het bedrag per week; null zonder weken. */
  perWeek: MoneySum | null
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

/** Een geldig potje (een naam, een soort en een geldige verdeling). */
export function validPot(pot: CostPot | undefined): pot is CostPot {
  return !!pot && typeof pot.id === 'string' && pot.id !== '' && typeof pot.name === 'string' && pot.name.trim() !== '' && POT_CATEGORIES.includes(pot.category) && validSpread(pot.spread)
}

/** De potjes van dit logboek (alleen geldige). */
export function potsOf(settings: Pick<Settings, 'costPots'> | null | undefined): CostPot[] {
  return Array.isArray(settings?.costPots) ? settings.costPots.filter(validPot) : []
}

/** De soort van een losse verdeelde uitgave (en het voorstel voor een nieuw potje), uit de soort uitgave. */
export function categoryOfExpense(tx: Pick<Transaction, 'category'>): PotCategory {
  switch (tx.category) {
    case 'opleiding':
      return 'training'
    case 'vervoer':
    case 'verblijf':
      return 'reizen'
    case 'uitrusting':
      return 'uitrusting'
    default:
      return 'overig'
  }
}

/**
 * De weken waarover verdeeld wordt: elke periode op het water die eindigt op of na `from` (dus ook de week waarin betaald
 * is) en begint op of voor `to`; met een organisatie de werk- en trainingsweken bij die organisatie (ook uit de naam,
 * zoals de teller: de trainingsweek draagt zelf ook een deel), zonder organisatie alle weken op het water (werk,
 * training en plezier). Een trip zonder datums telt niet.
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

/** Een deel van een bedrag (per valuta), in centen afgerond. */
export function partOf(sum: MoneySum, num: number, den: number): MoneySum {
  const out = emptySum()
  out.eur = round2((sum.eur * num) / den)
  for (const [c, v] of Object.entries(sum.other) as [Currency, number][]) out.other[c] = round2((v * num) / den)
  return out
}

/** Het totaal van uitgaven: in euro met de koers van elke betaaldag, zonder koers apart per valuta. */
export function sumOf(members: readonly Transaction[]): MoneySum {
  const total = emptySum()
  for (const m of members) addTo(total, m.amount, m.currency, eurOf(m))
  return total
}

function build(key: string, members: Transaction[], spread: Spread, category: PotCategory, trips: readonly Trip[], legs: readonly Leg[], today: string, extra: Pick<SpreadCost, 'tx' | 'pot'>): SpreadCost {
  const over = spreadWeeks(spread, trips, legs, today)
  const weeks = over.reduce((n, w) => n + w.weeks, 0)
  const weeksDone = over.filter((w) => !w.planned).reduce((n, w) => n + w.weeks, 0)
  const total = sumOf(members)
  return { key, ...extra, members, category, spread, total, over, weeks, weeksDone, perWeek: weeks > 0 ? partOf(total, 1, weeks) : null }
}

/** Zit deze uitgave in een (bestaand) potje? */
export function inPot(tx: Pick<Transaction, 'potId'>, pots: readonly CostPot[]): CostPot | undefined {
  return tx.potId ? pots.find((p) => p.id === tx.potId) : undefined
}

/**
 * Alle verdeelde bedragen: elk potje (ook een leeg potje) en elke losse verdeelde uitgave, met hun weken en het bedrag
 * per week; per soort, daarbinnen het nieuwste eerst. Een uitgave in een potje telt alleen in dat potje.
 */
export function spreadCosts(transactions: readonly Transaction[], trips: readonly Trip[], legs: readonly Leg[], today: string, pots: readonly CostPot[] = []): SpreadCost[] {
  const out: SpreadCost[] = []
  const byPot = new Map<string, Transaction[]>(pots.map((p) => [p.id, []]))
  for (const tx of active(transactions)) {
    if (!canSpread(tx)) continue
    const pot = inPot(tx, pots)
    if (pot) byPot.get(pot.id)!.push(tx)
    else if (validSpread(tx.spread)) out.push(build(tx.id, [tx], tx.spread, categoryOfExpense(tx), trips, legs, today, { tx }))
  }
  for (const pot of pots) {
    const members = byPot.get(pot.id)!.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    out.push(build(`pot:${pot.id}`, members, pot.spread, pot.category, trips, legs, today, { pot }))
  }
  const latest = (c: SpreadCost) => c.members.at(-1)?.date ?? c.spread.from
  return out.sort((a, b) => POT_CATEGORIES.indexOf(a.category) - POT_CATEGORIES.indexOf(b.category) || latest(b).localeCompare(latest(a)) || a.key.localeCompare(b.key))
}

/** Het aandeel van één verdeeld bedrag in één trip. */
export interface SpreadShare {
  cost: SpreadCost
  /** Weken van deze trip. */
  weeks: number
  amount: MoneySum
}

/** Uitgaven van één verdeeld bedrag die bij deze trip betaald zijn. */
export interface SpreadPaid {
  cost: SpreadCost
  txs: Transaction[]
  amount: MoneySum
}

export interface TripTrueCost {
  /** Verdeelde uitgaven die bij deze trip betaald zijn: die worden voor het overzicht eruit gehaald. */
  paidHere: SpreadPaid[]
  paidHereSum: MoneySum
  /** Het aandeel van elk verdeeld bedrag waar deze trip onder valt. */
  shares: SpreadShare[]
  sharesSum: MoneySum
  /** De aandelen per soort (training, reizen, uitrusting, overig), alleen soorten met een aandeel. */
  byCategory: { category: PotCategory; shares: SpreadShare[]; sum: MoneySum }[]
  /** Resultaat van de trip + wat hier verdeeld betaald is − de aandelen: wat de week eigenlijk opleverde. */
  trueResult: MoneySum
}

/**
 * Het eigenlijke resultaat van een trip: het resultaat (de som van zijn transacties) zonder de verdeelde uitgaven die
 * hier betaald zijn, en met zijn aandeel in alle verdeelde bedragen. Alleen een overzicht: niets wordt opgeslagen.
 * Het aandeel is precies bedrag × weken van de trip ÷ alle weken (in centen afgerond), zodat de aandelen van alle weken
 * samen het bedrag zijn (op afronding na).
 */
export function tripTrueCost(trip: Pick<Trip, 'id'>, result: MoneySum, costs: readonly SpreadCost[]): TripTrueCost {
  const paidHere: SpreadPaid[] = []
  const paidHereSum = emptySum()
  for (const cost of costs) {
    const txs = cost.members.filter((m) => m.tripId === trip.id)
    if (txs.length === 0) continue
    const amount = sumOf(txs)
    paidHere.push({ cost, txs, amount })
    addSums(paidHereSum, amount)
  }
  const shares: SpreadShare[] = []
  const sharesSum = emptySum()
  for (const cost of costs) {
    const week = cost.over.find((w) => w.trip.id === trip.id)
    // Een leeg potje heeft geen aandeel.
    if (!week || cost.weeks === 0 || cost.members.length === 0) continue
    const amount = partOf(cost.total, week.weeks, cost.weeks)
    shares.push({ cost, weeks: week.weeks, amount })
    addSums(sharesSum, amount)
  }
  const byCategory = POT_CATEGORIES.map((category) => {
    const own = shares.filter((s) => s.cost.category === category)
    const sum = emptySum()
    for (const s of own) addSums(sum, s.amount)
    return { category, shares: own, sum }
  }).filter((g) => g.shares.length > 0)
  const trueResult = emptySum()
  addSums(trueResult, result)
  addSums(trueResult, paidHereSum)
  addSums(trueResult, sharesSum, -1)
  return { paidHere, paidHereSum, shares, sharesSum, byCategory, trueResult }
}

/** Hoort deze trip bij een verdeeld bedrag (hier betaald, of een van de weken)? Dan toont hij zijn eigenlijke kosten. */
export function touchesSpread(tripId: string, costs: readonly SpreadCost[]): boolean {
  return costs.some((c) => c.members.some((m) => m.tripId === tripId) || c.over.some((w) => w.trip.id === tripId))
}
