// Alle datatypen. Elk record heeft id (UUIDv4), updatedAt (ISO) en deletedAt (ISO of null, tombstone).

export interface SyncRecord {
  id: string
  updatedAt: string
  deletedAt: string | null
}

export type Role = 'schipper' | 'co-schipper' | 'bemanningslid' | 'trainee' | 'instructeur'

export const ROLES: readonly Role[] = ['schipper', 'co-schipper', 'bemanningslid', 'trainee', 'instructeur']


// Een tocht is ook een week (release 2+). Alle weekvelden zijn optioneel: oudere en geïmporteerde tochten hebben
// alleen een naam; type en datums worden dan afgeleid (src/model/weeks.ts) tot Olivier de week bewerkt.

export type WeekType = 'training-geven' | 'skipper-charter' | 'zelf-cruisen' | 'zelf-trainen' | 'delivery' | 'overig'
export const WEEK_TYPES: readonly WeekType[] = ['training-geven', 'skipper-charter', 'zelf-cruisen', 'zelf-trainen', 'delivery', 'overig']

// Periodemodel (docs/PERIODEMODEL.md): elke dag hoort bij hoogstens één periode. Werk, training en plezier zijn trips
// (op het water, trips.json.enc); reis, thuis en vrij zijn periodes aan land (periods.json.enc).

export type PeriodKind = 'werk' | 'training' | 'plezier' | 'reis' | 'thuis' | 'vrij'
export type WaterKind = 'werk' | 'training' | 'plezier'
export const WATER_KINDS: readonly WaterKind[] = ['werk', 'training', 'plezier']
export type StayKind = 'reis' | 'thuis' | 'vrij'
export const STAY_KINDS: readonly StayKind[] = ['reis', 'thuis', 'vrij']
/** Subtypes van werk (de andere WeekType-waarden horen bij training en plezier). */
export const WORK_TYPES: readonly WeekType[] = ['training-geven', 'skipper-charter', 'delivery', 'overig']
export type TravelMode = 'vliegtuig' | 'boot' | 'trein' | 'bus' | 'auto' | 'overig'
export const TRAVEL_MODES: readonly TravelMode[] = ['vliegtuig', 'boot', 'trein', 'bus', 'auto', 'overig']

/**
 * Een periode aan land (periods.json.enc): reis, thuis of vrij, van een begin- tot en met een einddatum. Zonder naam
 * toont de app "Thuis", "Vrij" of "Reis <van> → <naar>". Geld hangt eraan via `Transaction.tripId`.
 */
export interface StayPeriod extends SyncRecord {
  kind: StayKind
  name?: string
  /** jjjj-mm-dd */
  startDate: string
  /** jjjj-mm-dd, inclusief. */
  endDate: string
  note?: string
  /** Alleen bij reis. */
  travel?: { from?: string; to?: string; by?: TravelMode }
}
/**
 * Organisatie van een trip: een eigen organisatie uit Instellingen → Organisaties (src/basis/organisatie.ts; de bestaande
 * zijn 'sailing-virgins' en 'yacht-week'), of 'eigen' of 'overig'.
 */
export type Organisation = string

/**
 * Deelnemer van een trip (student of gast, regel 14): alleen voornaam, optioneel land en optioneel kort kenmerk
 * (initiaal of bijnaam, geen achternaam), met niveau en cursus voor studenten. Geen contactgegevens.
 */
/**
 * De rol van een persoon op een trip (Meer → Personen, november 2026): student (met checklist), gast, crew, medezeiler
 * (samen gezeild, bijvoorbeeld op een offshore), schipper of overig. Ontbreekt = volgt uit de trip (`participantRole`).
 */
export type PersonRole = 'student' | 'gast' | 'crew' | 'medezeiler' | 'schipper' | 'overig'
export const PERSON_ROLES: readonly PersonRole[] = ['student', 'gast', 'crew', 'medezeiler', 'schipper', 'overig']

export interface Participant {
  id: string
  firstName: string
  /** Schrijfversie 12: de rol op deze trip. Ontbreekt = volgt uit de trip. */
  role?: PersonRole
  level?: StudentLevel
  curriculumId?: string
  /** Land zoals Olivier het schrijft ("VS", "Duitsland"). */
  country?: string
  /** Kort kenmerk om dubbele voornamen uit elkaar te houden: initiaal of bijnaam. */
  tag?: string
  /**
   * Terugkerende gast: zelfde id als de deelnemer van een eerdere trip (na "ja" op "Is dit dezelfde persoon?"). Gelijk
   * aan het eigen id na "nee", zodat de vraag niet terugkomt. Ontbreekt = nog niet gevraagd.
   */
  guestId?: string
  /**
   * Schrijfversie 16: de cursussen die deze student in de lesweek doet (meerdere tegelijk, zoals 101 en 103). Ontbreekt =
   * nog niet gekozen (src/model/lesweek.ts).
   */
  courses?: LessonCourse[]
}

/** Een cursus in de lesweek. `plus` is geen certificaat: extra uitdaging voor een sterke student (104+). */
export type LessonCourse = '101' | '103' | '104' | '114' | '106' | 'plus'

/**
 * Een afgevinkt blok van de lesweek (src/model/lesweek.ts): de datum, en bij een studentblok de studenten (deelnemer-id's)
 * die het nog niet kunnen.
 */
export interface LessonCheck {
  at: string
  open?: string[]
}

/** Dagdeel in de lesweekplanner: ochtend, middag of eind van de dag (examens, rond 17–18 uur). */
export type LessonSlot = 'ochtend' | 'middag' | 'avond'

/** Eén dag van de lesweekplanner: wind (ontbreekt = normaal), steiger beschikbaar, en de blok-id's per dagdeel. */
export interface LessonPlanDay {
  date: string
  wind?: 'weinig' | 'veel'
  dock?: boolean
  ochtend: string[]
  middag: string[]
  avond: string[]
}

export interface LessonPlan {
  days: LessonPlanDay[]
}

/** Van wie een fooi komt. Ontbreekt = onbekend (ook bij oudere fooien). */
export type TipFrom =
  | { kind: 'onbekend' }
  | { kind: 'groep' }
  /** Eén of meer deelnemers van de trip; `amounts` per persoon, zonder = samen gegeven. */
  | { kind: 'personen'; participantIds: string[]; amounts?: Record<string, number> }

/**
 * Status van het salaris van een tocht (een transactie van soort loon): verwacht (nog niet binnen), ontvangen, of geen
 * salaris (zelf zo gekozen; bedrag 0, telt nergens mee). Een loon zonder status is ontvangen (elk loon van vóór dit veld
 * was echt geld).
 */
export type SalaryStatus = 'verwacht' | 'ontvangen' | 'geen'

/** Een eerder seizoen: organisatie en jaar (Geld → Eerder seizoen), voor geld waarvan Olivier de tocht niet meer weet. */
export interface Season {
  org: Organisation
  year: number
}

/** Standaardbedrag per organisatie (Instellingen → Salaris per organisatie). */
export interface SalaryDefault {
  amount: number
  currency: Currency
}

/**
 * Hoe een organisatie uitbetaalt (Instellingen → Salaris per organisatie): na elke trip, of maandelijks rond dag N
 * voor de trips van de vorige maand. Ontbreekt = na elke trip.
 */
export type PayoutRule = { kind: 'per-trip' } | { kind: 'maandelijks'; day: number }

/**
 * Soort uitgave (docs/PERIODEMODEL.md): reizen (in de data 'vervoer'), eten en drinken, verblijf, opleiding, uitrusting,
 * overig. Opleiding en uitrusting zijn `kind: investering` (investering in de zeilcarrière), de rest `kind: kosten`.
 * Ontbreekt = overig (bij een investering van vóór het periodemodel: nog niet bekend, zie Nakijken).
 */
export type CostCategory = 'vervoer' | 'eten' | 'verblijf' | 'opleiding' | 'uitrusting' | 'overig'
export const COST_CATEGORIES: readonly CostCategory[] = ['vervoer', 'eten', 'verblijf', 'opleiding', 'uitrusting', 'overig']

/** Status van een declaratie: open (nog niet ingediend), ingediend, terugbetaald. */
export type ClaimStatus = 'open' | 'ingediend' | 'terugbetaald'
/**
 * Soort declaratie: een declaratie bij de organisatie, geld dat Olivier voor iemand voorschoot (die het terugbetaalt), of
 * geld dat iemand voor Olivier voorschoot (een schuld: Olivier betaalt het terug). Ontbreekt = declaratie.
 */
export type ClaimKind = 'declaratie' | 'voorgeschoten' | 'schuld'
export const CLAIM_KINDS: readonly ClaimKind[] = ['declaratie', 'voorgeschoten', 'schuld']

/**
 * Een declaratie (claims.json.enc): een uitgave die de organisatie terugbetaalt. Het bonnetje staat versleuteld in de
 * kluis (een document in documents/index.json.enc met zijn bestand), deze declaratie verwijst ernaar.
 */
export interface Claim extends SyncRecord {
  /** jjjj-mm-dd: datum van de uitgave. */
  date: string
  /** Ontbreekt = declaratie (zoals elke declaratie van vóór deze versie). */
  kind?: ClaimKind
  /** Bij voorgeschoten en schuld: alleen de voornaam van de ander (regel 14). */
  person?: string
  tripId?: string
  note?: string
  amount?: number
  currency?: Currency
  /** Het bonnetje in de kluis. */
  documentId?: string
  status: ClaimStatus
  /** jjjj-mm-dd */
  submittedAt?: string
  /**
   * Terugbetaald: datum, bedrag en het inkomen (soort terugbetaling) bij Geld. Bij een schuld: betaald, met de uitgave
   * (id `betaling:<claim>`) bij Geld.
   */
  repaid?: { date: string; amount: number; currency: Currency; transactionId?: string }
}

/** Dagsoort voor de kosten per dag (thuis, reis, werk, rust); de andere dagsoorten tellen als thuis. */
export type CostDayType = 'thuis' | 'reis' | 'werk' | 'rust'
export const COST_DAY_TYPES: readonly CostDayType[] = ['thuis', 'reis', 'werk', 'rust']

/**
 * Een vaste last (fixedcosts.json.enc): naam en valuta, met het bedrag per maand vanaf een maand. Een wijziging geldt
 * "vanaf maand …", zodat oude maanden blijven kloppen; 0 = gestopt.
 */
export interface FixedCost extends SyncRecord {
  name: string
  currency: Currency
  /** Oudste eerst; `from` is jjjj-mm. */
  amounts: { from: string; amount: number }[]
  /**
   * Schrijfversie 16: `jaar` = een jaarlijks bedrag (een abonnement), betaald in de maand van `from` van het bedrag dat
   * geldt, elk jaar opnieuw. Ontbreekt = per maand.
   */
  every?: 'jaar'
}

export interface WeekReview {
  /** Reviewscore zoals de organisatie die geeft, bijvoorbeeld 9,4. */
  score?: number
  /** Citaten uit reviews; Engelstalige citaten blijven Engels. */
  quotes: string[]
  /** Oliviers eigen cijfer voor de trip (1–10). */
  rating?: number
  /** Eén zin: wat leerde ik. */
  lesson?: string
}

export type BoatKind = 'catamaran' | 'eenromp' | 'motor' | 'overig'
export const BOAT_KINDS: readonly BoatKind[] = ['catamaran', 'eenromp', 'motor', 'overig']

/** Geplande etappe van een trip (uit een route-sjabloon of "Herhaal vorige trip"); dag 0 = startdatum. */
export interface PlannedLeg {
  day: number
  from: string
  to: string
  /** Afstand van deze etappe in het sjabloon; het voorstel uit de historie gaat voor. */
  nm?: number
}

export interface Trip extends SyncRecord {
  name: string
  /**
   * Soort periode op het water. Ontbreekt bij trips van vóór het periodemodel: dan afgeleid uit type, organisatie,
   * rollen en naam (src/model/trip-kind.ts). `type` blijft het subtype (werk) en wat oudere versies lezen.
   */
  kind?: WaterKind
  type?: WeekType
  /** jjjj-mm-dd */
  startDate?: string
  /** jjjj-mm-dd, inclusief; standaard startDate + 6 dagen. Een trip kan elke lengte hebben. */
  endDate?: string
  /** Naam van de boot. */
  boat?: string
  /** Merk en model, bijvoorbeeld "Lagoon 42". */
  boatModel?: string
  /** Lengte over alles in voet (zoals in charter- en RYA-logboeken); de app toont ook meters. */
  boatLengthFt?: number
  boatKind?: BoatKind
  /** Thuishaven of basis van de boot, bijvoorbeeld "Nanny Cay"; vult het startpunt van de eerste dag voor. */
  base?: string
  /** Charterbedrijf of eigenaar. */
  charter?: string
  area?: string
  organisation?: Organisation
  participants?: Participant[]
  note?: string
  review?: WeekReview
  /** jjjj-mm-dd waarop de week is afgerond. */
  closedAt?: string
  /** Geplande etappes; Vandaag biedt "Zoals gepland" voor de etappe van vandaag. */
  route?: PlannedLeg[]
  /** Afgevinkte punten van de vaste checklists: per checklist-id de id's van de afgevinkte punten. */
  checks?: Record<string, string[]>
  /**
   * De datums volgen de dagen (aangemaakt via Toevoegen → Dag): begin en eind schuiven mee als er dagen bijkomen of
   * weggaan. Stelt Olivier de datums zelf in, dan vervalt dit (src/model/trip-dates.ts).
   */
  datesFromDays?: boolean
  /**
   * Aantal gasten als er geen deelnemers met naam zijn (Yacht Week): alleen een getal, voor de fooi per gast. Met
   * deelnemers telt hun aantal.
   */
  guestCount?: number
  /**
   * Schrijfversie 13: de fooi die Olivier van deze trip verwacht (Geld → Verwacht → Gepland, per charter in te stellen).
   * Ontbreekt = de standaardfooi van de organisatie, anders het eigen gemiddelde.
   */
  expectedTip?: SalaryDefault
  /**
   * Schrijfversie 14 (berichtengenerator): wat de app voor een bericht nog niet weet (verzamelplaats, verzameltijd,
   * kaartlink, check-in, check-out, eindplaats, schipper), alleen voor deze trip. Ontbreekt = de standaard van de organisatie.
   */
  messageFields?: Partial<Record<MessageField, string>>
  /**
   * Schrijfversie 14: per soort bericht (introductie, afsluiting, eigen soort) of het verstuurd is of niet nodig, met de
   * datum. De tekst van het bericht zelf wordt nooit bewaard (regel 14: voornamen alleen in de trip).
   */
  messages?: Record<string, MessageMark>
  /** Schrijfversie 16: de afgevinkte blokken van de lesweek, per blok-id (T1, P3, examen-101). */
  lessonChecks?: Record<string, LessonCheck>
  /** Schrijfversie 16: de weekplanning van de lesweek (src/model/lesweek-plan.ts). */
  lessonPlan?: LessonPlan
  /** Schrijfversie 20 (weekritme, src/model/weekritme.ts): per punt een andere dag, gedaan of overgeslagen. */
  rhythm?: Record<string, RhythmMark>
  /** Schrijfversie 20: eigen punten in het weekritme van deze trip. */
  rhythmOwn?: RhythmOwn[]
}

/** Wat Olivier met een punt van het weekritme deed: een andere dag (jjjj-mm-dd), gedaan of overgeslagen (op een datum). */
export interface RhythmMark {
  date?: string
  done?: string
  skipped?: string
}

/** Een eigen punt in het weekritme van een trip. */
export interface RhythmOwn {
  id: string
  title: string
  /** jjjj-mm-dd */
  date: string
}

/** De velden van een bericht die de app niet uit de trip, boot of plaatsen kan halen. */
export type MessageField = 'meetingPlace' | 'meetingLink' | 'meetingTime' | 'checkIn' | 'checkOut' | 'endPlace' | 'skipper'
export const MESSAGE_FIELDS: readonly MessageField[] = ['meetingPlace', 'meetingLink', 'meetingTime', 'checkIn', 'checkOut', 'endPlace', 'skipper']

/** Verstuurd of niet nodig, op een datum (jjjj-mm-dd). */
export interface MessageMark {
  status: 'verstuurd' | 'niet-nodig'
  date: string
}

/** Per organisatie: de standaard voor de berichtvelden (de laatst gebruikte waarde) en hoeveel dagen vooraf de introductie. */
export type MessageDefaults = Partial<Record<MessageField, string>> & { introDaysBefore?: number }

/**
 * Sjabloon voor een bericht aan de gasten (templates.json.enc, Meer → Berichten). Gewone tekst met invulvelden
 * (`{guests}`, `{boat}` …, zie src/model/messages.ts). Hoort bij een soort bericht, in één taal, en eventueel bij één
 * organisatie en/of soort trip; zonder beide is het de algemene terugval.
 */
export interface MessageTemplate extends SyncRecord {
  /** 'introductie', 'afsluiting' of een eigen soort (`eigen:<id>`). */
  kind: string
  /** De naam van een eigen soort ("Herinnering dag voor vertrek"). */
  kindName?: string
  lang: 'nl' | 'en'
  organisation?: Organisation
  tripType?: WeekType
  text: string
}

/**
 * Een notitie in het kladblok (notes.json.enc, Meer → Kladblok): vrije tekst, meestal ingesproken via de microfoon van
 * het toetsenbord, met de dag waarop hij gemaakt is en de trip van die dag (als die er is). Om later te kopiëren.
 */
export interface Note extends SyncRecord {
  /** jjjj-mm-dd */
  date: string
  text: string
  tripId?: string
}

export interface Leg extends SyncRecord {
  tripId: string
  /** jjjj-mm-dd */
  date: string
  fromPlace: string
  fromCountry: string
  toPlace: string
  toCountry: string
  role: Role
  boat: string
  skipperName?: string
  coSkipperName?: string
  /** Tekst, bijvoorbeeld "2-3". */
  windBft?: string
  nmInland: number
  nmSea: number
  nmTidal: number
  nightHours: number
  notes?: string
  dateEstimated: boolean
  source: 'import' | 'manual'
}

/** Inkomsten: fooi, loon (of dagtarief), bonus (of provisie), terugbetaling van onkosten, overig; uitgaven: kosten, investering. */
export type TransactionKind = 'fooi' | 'loon' | 'bonus' | 'terugbetaling' | 'overig-inkomen' | 'kosten' | 'investering'
export const INCOME_KIND_LIST = ['fooi', 'loon', 'bonus', 'terugbetaling', 'overig-inkomen'] as const
export type IncomeKind = (typeof INCOME_KIND_LIST)[number]
export type TransactionSource = 'yacht-week' | 'sailing-virgins' | 'delivery' | 'overig'
export type Currency = 'EUR' | 'USD' | 'GBP' | 'HRK' | 'CHF' | 'SEK' | 'DKK' | 'NOK' | 'XCD'
/** Soorten invoer met een eigen laatst gebruikte valuta (Settings.lastCurrencies). */
export type CurrencyKind = 'fooi' | 'inkomen' | 'uitgave' | 'salaris' | 'seizoen' | 'declaratie' | 'vast' | 'scenario'

export const CURRENCIES: readonly Currency[] = ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'DKK', 'NOK', 'XCD', 'HRK']
export interface Transaction extends SyncRecord {
  /** jjjj-mm-dd */
  date: string
  kind: TransactionKind
  /** Altijd positief; de richting volgt uit kind. */
  amount: number
  currency: Currency
  /** Bij EUR gelijk aan amount; bij andere valuta amount / rate zodra de koers van de datum definitief bekend is. */
  amountEur?: number
  /** Gebruikte ECB-koers (valuta per 1 EUR) en de datum daarvan (transactiedatum of de werkdag ervoor). */
  rate?: number
  rateDate?: string
  /** Werkelijk ontvangen eurobedrag, optioneel; gaat voor de omrekening. */
  receivedEur?: number
  source: TransactionSource
  /** De trip; bij inkomsten gekozen (standaard de trip van de datum), bij uitgaven automatisch op datum. */
  tripId?: string
  note?: string
  /** Alleen bij een fooi: van wie. */
  tipFrom?: TipFrom
  /**
   * Alleen bij loon: het salaris van een tocht (precies één per tocht, src/domain/geldmodel.ts). Ontbreekt = ontvangen.
   * Verwacht en geen zijn nog geen geld: ze tellen niet in verdiend, de transacties of het jaaroverzicht.
   */
  status?: SalaryStatus
  /** Alleen bij een verwacht salaris: na "Nog niet" vraagt Vandaag pas vanaf deze datum (jjjj-mm-dd) opnieuw. */
  askAfter?: string
  /**
   * Alleen bij een verwacht salaris: "Nog niet ontvangen" (december 2026). Zonder dit veld telt een verwacht salaris vanaf
   * zijn datum (de laatste dag van de tocht) als ontvangen (salaryStatus in src/domain/geldmodel.ts).
   */
  late?: true
  /** Gekoppeld aan een eerder seizoen in plaats van een tocht (nooit allebei). */
  season?: Season
  /** Alleen bij kosten: vervoer, eten en drinken of overig (ontbreekt = overig). */
  category?: CostCategory
  /** De declaratie waar deze uitgave of terugbetaling bij hoort (claims.json.enc). */
  claimId?: string
  /**
   * Geboekte vaste last van een voorbije maand (id `vast:<vaste last>:<jjjj-mm>`, src/model/fixed-bookings.ts): hangt
   * aan de maand, niet aan een periode.
   */
  fixedCostId?: string
  /**
   * Schrijfversie 16: een privé-uitgave (bijvoorbeeld een cadeau): kosten om te leven die bewust bij geen periode horen.
   * Geen `tripId`, en nooit in Nakijken als "geld zonder periode".
   */
  personal?: boolean
  /**
   * Schrijfversie 18: alleen bij een uitgave, over welke weken hij in het overzicht "Eigenlijke kosten" verdeeld wordt
   * (src/model/spread.ts). Verandert niets aan waar de uitgave staat of meetelt.
   */
  spread?: Spread
  /**
   * Schrijfversie 19: het potje (`Settings.costPots`) waar deze uitgave in zit. Het potje wordt als geheel over weken
   * verdeeld; een uitgave in een potje heeft geen eigen `spread`. Verandert niets aan waar de uitgave staat of meetelt.
   */
  potId?: string
  /**
   * Eén uitbetaling van een organisatie voor meerdere trips ("SV betaalde € X op <datum>"): per trip een eigen
   * inkomen (naar verhouding van het verwachte salaris), met hetzelfde payoutId.
   */
  payoutId?: string
}

/**
 * Een uitgave verdelen over weken, alleen als overzicht: met een organisatie over de werkweken bij die organisatie,
 * zonder over alle weken op het water; die beginnen op of na `from` (en op of voor `to`). Gedaan en gepland tellen mee.
 */
export interface Spread {
  org?: string
  from: string
  to?: string
}

/** Soort van een potje (en van een losse verdeelde uitgave) in het overzicht Eigenlijke kosten. */
export type PotCategory = 'training' | 'reizen' | 'uitrusting' | 'overig'

/**
 * Een potje kosten (schrijfversie 19, src/model/spread.ts): losse uitgaven (de cursus, alle Ubers en het hotel van een
 * Yachtmaster-week; Navionics en ander gereedschap) samen, als één bedrag over weken verdeeld. Alleen een overzicht.
 */
export interface CostPot {
  id: string
  name: string
  category: PotCategory
  spread: Spread
}

export type AddTab = 'trip' | 'dag' | 'inkomsten' | 'uitgave' | 'skill' | 'declaratie'
export type Water = 'zee' | 'getij' | 'binnen'

export interface Settings extends SyncRecord {
  /**
   * 'settings' = de instellingen; `laatst:<apparaat-id>` = wat dit apparaat het laatst koos bij invoer (boot, rol, valuta,
   * ...), een eigen record per apparaat (src/model/settings.ts), zodat loggen nooit een instelling van een ander apparaat
   * overschrijft.
   */
  id: 'settings' | `laatst:${string}`
  lastBoat: string
  lastRole: Role
  lastCurrency: Currency
  /**
   * De laatst gebruikte valuta per soort invoer (fooi, ander inkomen, uitgave, salaris, eerder seizoen, declaratie, vaste
   * last, scenario), zodat één fooi in dollars een uitgave daarna niet stil in dollars zet. `lastCurrency` blijft voor
   * oudere versies.
   */
  lastCurrencies?: Partial<Record<CurrencyKind, Currency>>
  lastSource: TransactionSource
  lastTripId?: string
  // Optionele velden (release 1): oudere data zonder deze velden blijft geldig; oudere apps laten ze staan.
  lastIncomeKind?: IncomeKind
  lastCostKind?: 'kosten' | 'investering'
  lastWater?: Water
  /** Jaardoel in nm voor de kaart op Vandaag; standaard 2.500. */
  yearGoalNm?: number
  /** De lopende week ("Nieuwe week starten" maakt een week actief; afronden maakt hem weer leeg). */
  activeWeekId?: string | null
  /** Boten (naam|model) die Olivier na een import bevestigd of overgeslagen heeft; die vraagt de app niet opnieuw. */
  boatsChecked?: string[]
  /** Herinnering in het agenda-bestand van een termijn: zoveel dagen vooraf (standaard 7). */
  reminderAlarmDays?: number
  /** Teller per organisatie: het nummer van de eerste trip in de app (voor trips van vóór de app); standaard 1. */
  orgFirst?: Partial<Record<CountedOrganisation, number>>
  /** Trips met alleen een afkorting in de naam (YW, SV) waarvan Olivier zei dat ze niet bij die organisatie horen. */
  orgAnswered?: string[]
  /** Standaardsalaris per organisatie; vult alleen trips zonder salaris die nog niet voorbij zijn. */
  salaryDefaults?: Partial<Record<Organisation, SalaryDefault>>
  /** Schrijfversie 13: verwachte fooi per trip per organisatie (Gepland); gaat voor het eigen gemiddelde. */
  tipDefaults?: Partial<Record<Organisation, SalaryDefault>>
  /** Schrijfversie 19: potjes kosten die samen over weken verdeeld worden (src/model/spread.ts). */
  costPots?: CostPot[]
  /** Schrijfversie 14: per organisatie de standaard voor berichten (verzamelplaats, tijden, dagen vooraf). */
  messageDefaults?: Partial<Record<Organisation, MessageDefaults>>
  /** Dagelijkse herinnering in de eigen agenda (Instellingen → Herinnering): tijd (uu:mm) en alleen op werkdagen. */
  dailyReminder?: { time: string; workdaysOnly: boolean }
  /** Uitbetaling per organisatie (na elke trip of maandelijks rond dag N); ontbreekt = na elke trip. */
  payouts?: Partial<Record<Organisation, PayoutRule>>
  /** Begin van de zeilcarrière (jjjj-mm-dd) voor "Sinds …" in Mijn positie; ontbreekt = 11 september 2026. */
  careerStart?: string
  /** Geld → Verwacht → Scenario: het actieve scenario (scenarios.json.enc). */
  activeScenarioId?: string | null
  /** Standaard variabele kosten per dag in euro per dagsoort, zolang de app nog te weinig eigen gegevens heeft. */
  costDefaults?: Partial<Record<CostDayType, number>>
  /** Laatst gekozen soort losse uitgave. */
  lastCostCategory?: CostCategory
  /** Periodemodel: wanneer de agenda en het geld één keer zijn omgezet (src/model/migrate-periods.ts). */
  periodsMigratedAt?: string
  /** Nakijken: punten waarvan Olivier zei "Klopt zo" (vaste sleutels per punt, src/model/review.ts). */
  reviewDismissed?: string[]
  /** Instellingen → Organisaties: naam en afkorting (src/basis/organisatie.ts). Ontbreekt = de bestaande (SV, YW). */
  organisations?: { id: string; name: string; short?: string }[]
  /** Een logboek dat leeg begon (na deze versie aangemaakt): geen organisaties, cursussen of startdatum vooraf. */
  startedEmpty?: boolean
  /** Cursuspakketten die zichtbaar zijn (src/model/seed-curricula.ts); ontbreekt = alle (een bestaand logboek). */
  curriculumPacks?: string[]
}

/** Organisaties met een eigen volgnummer per trip ("SV #3", "YW #10"): die met een afkorting (src/basis/organisatie.ts). */
export type CountedOrganisation = string

// Training (release 2). Bond-onafhankelijk: ASA, RYA, CWO of een eigen cursus.

export type CurriculumBody = 'ASA' | 'RYA' | 'CWO' | 'eigen'
export const CURRICULUM_BODIES: readonly CurriculumBody[] = ['ASA', 'RYA', 'CWO', 'eigen']
export type TopicKind = 'theorie' | 'praktijk'

/** Tekst in beide talen; een lege vertaling valt terug op de andere taal. */
export interface LocalizedText {
  nl: string
  en: string
}

export interface Topic {
  id: string
  title: LocalizedText
  kind: TopicKind
  /** Examenkritisch: komt bovenaan zolang een student het nog niet geoefend heeft. */
  examCritical: boolean
}

export interface TopicGroup {
  id: string
  title: LocalizedText
  topics: Topic[]
}

export interface Curriculum extends SyncRecord {
  body: CurriculumBody
  /** Bijvoorbeeld "101" of "Day Skipper". */
  courseCode: string
  name: LocalizedText
  groups: TopicGroup[]
  /** seed: meegeleverd door de app (ook na bewerken); eigen: door Olivier gemaakt of geïmporteerd. */
  source: 'seed' | 'eigen'
}

// Studenten (release 2). Alleen voornaam, cursus, niveau, voortgang en examenuitslag (beveiligingsregel 14).

export type StudentLevel = 'beginner' | 'gemiddeld' | 'gevorderd'
export const STUDENT_LEVELS: readonly StudentLevel[] = ['beginner', 'gemiddeld', 'gevorderd']
export type TopicStatus = 'nieuw' | 'geoefend' | 'beheerst'

export interface TopicProgress {
  status: TopicStatus
  updatedAt: string
}

export interface StudentExam {
  /** jjjj-mm-dd */
  date: string
  passed: boolean
  note?: string
}

export interface Student extends SyncRecord {
  firstName: string
  curriculumId: string
  level: StudentLevel
  /** Per onderwerp-id; een onderwerp zonder regel staat op "nieuw". */
  progress: Record<string, TopicProgress>
  exam?: StudentExam
  note?: string
  /** jjjj-mm-dd waarop de student begon; bepaalt de week in het overzicht. */
  startedAt?: string
  /** jjjj-mm-dd; gearchiveerde studenten staan apart en zijn te wissen. */
  archivedAt?: string | null
  /** De week (tocht) waar de student bij hoort. Ontbreekt bij oudere studenten: dan de week waarin startedAt valt. */
  weekId?: string
}

// Weekplanning (release 2). Groepen verwijzen naar studenten via id; namen staan alleen in students.json.enc.

export type DaySlot = 'ochtend' | 'middag' | 'avond'
export const DAY_SLOTS: readonly DaySlot[] = ['ochtend', 'middag', 'avond']

export interface PlanGroup {
  id: string
  /** Bijvoorbeeld "Groep A" of de bootnaam; geen studentnamen nodig. */
  name: string
  curriculumId: string
  level: StudentLevel
  studentIds: string[]
}

export interface PlanBlock {
  /** Vast id per blok, zodat een blok te verplaatsen is naar een andere dag of een ander dagdeel. */
  id: string
  slot: DaySlot
  groupIds: string[]
  /** Onderwerpen van het blok (bij thema's: alle onderwerpen van die thema's). */
  topicIds: string[]
  /** Thema's: onderdelen (groepen) van de cursus. Een planning met thema's toont die in plaats van losse onderwerpen. */
  themeIds?: string[]
  /** Eigen thema's als tekst ("Mooring ball oppikken"), naast of in plaats van de thema's van de cursus. */
  ownThemes?: string[]
  location?: string
  note?: string
}

export interface PlanDay {
  /** jjjj-mm-dd */
  date: string
  blocks: PlanBlock[]
}

export interface WeekPlan extends SyncRecord {
  title: string
  /** jjjj-mm-dd */
  startDate: string
  dayCount: number
  tripId?: string
  groups: PlanGroup[]
  days: PlanDay[]
}

/** Een plaats met een punt op de kaart (places.json.enc); dagen verwijzen er via de naam naar. */
export interface Place extends SyncRecord {
  name: string
  lat: number
  lon: number
  country?: string
}

/** Deadline (iets wat vóór een datum moet gebeuren) of vervaldatum (iets wat dan verloopt). */
export type ReminderKind = 'deadline' | 'vervalt'
export const REMINDER_KINDS: readonly ReminderKind[] = ['deadline', 'vervalt']

/** Terugkerende termijn: afronden zet de datum een maand of een jaar verder. */
export type ReminderRepeat = 'maandelijks' | 'jaarlijks'
export const REMINDER_REPEATS: readonly ReminderRepeat[] = ['maandelijks', 'jaarlijks']

/** Termijn: bijvoorbeeld "Vliegticket boeken" (deadline) of "Pinpas" (vervalt). */
export interface Reminder extends SyncRecord {
  title: string
  /** jjjj-mm-dd */
  date: string
  kind: ReminderKind
  /** jjjj-mm-dd waarop afgerond, of null. */
  doneAt: string | null
  note?: string
  repeat?: ReminderRepeat
}

/** Vaste checklist (safety briefing, check-in, check-out, paklijst); per trip af te vinken, als sjabloon te bewerken. */
export interface ChecklistItem {
  id: string
  text: LocalizedText
}

export interface Checklist extends SyncRecord {
  title: LocalizedText
  items: ChecklistItem[]
  /** Bij welke soorten trip de lijst in Deze trip staat; leeg of ontbrekend = bij elke trip. */
  tripTypes?: WeekType[]
  /** seed: meegeleverd (ook na bewerken); eigen: door Olivier gemaakt. */
  source: 'seed' | 'eigen'
}

/** Dagsoort in de agenda. optie = onder voorbehoud (gestreept). */
/** onbeschikbaar: bezet (geen werk), met een optionele reden die alleen Olivier ziet. */
export type DayType = 'werk' | 'rust' | 'reis' | 'thuis' | 'onbeschikbaar' | 'beschikbaar' | 'optie'
export const DAY_TYPES: readonly DayType[] = ['werk', 'rust', 'reis', 'thuis', 'onbeschikbaar', 'beschikbaar', 'optie']

export interface DayTravel {
  from: string
  to: string
  /** Vluchtnummer of korte omschrijving. */
  flight?: string
}

/**
 * Een dag die Olivier zelf heeft ingesteld (calendar.json.enc). Alle andere dagen worden afgeleid uit trips en dagen
 * (src/model/calendar.ts). id = `dag:<datum>`, zodat twee apparaten dezelfde dag samenvoegen (laatste updatedAt wint);
 * terug naar automatisch = tombstone.
 */
export interface CalendarDay extends SyncRecord {
  date: string
  type: DayType
  location?: string
  travel?: DayTravel
  /** Boot op deze dag, als die afwijkt van de boot van de trip. */
  boat?: string
  note?: string
  /** Bij onbeschikbaar: de reden. Alleen voor Olivier; nooit in gedeelde overzichten of de PDF. */
  reason?: string
}

/**
 * Weekafsluiting (weekreviews.json.enc): cijfer en één zin over een week (maandag tot en met zondag). id =
 * `week:<jjjj>-W<ww>` (ISO-week), zodat twee apparaten dezelfde week samenvoegen. De samenvatting wordt niet opgeslagen
 * maar steeds uitgerekend uit de dagen, de agenda en de studenten (src/model/week-review.ts).
 */
export interface WeekClosing extends SyncRecord {
  /** ISO-week, bijv. "2026-W44". */
  week: string
  /** Maandag van de week (jjjj-mm-dd). */
  start: string
  /** 1–10. */
  rating?: number
  lesson?: string
}

/** Een doel dat zichzelf vult uit de gegevens van de app. */
export type GoalMetric = 'nm' | 'trips' | 'yachtmaster' | 'inkomsten'
export const GOAL_METRICS: readonly GoalMetric[] = ['nm', 'trips', 'yachtmaster', 'inkomsten']

/**
 * Doel (goals.json.enc, src/model/goals.ts). `auto`: vult zichzelf uit de app (nm, trips bij een organisatie,
 * Yachtmaster-voortgang, inkomsten) voor een kalenderjaar. `meting`: Olivier meet zelf (bijv. gewicht of keer sporten
 * per week); de metingen zijn losse sessies (sessions.json.enc) met `goalId`.
 */
export interface Goal extends SyncRecord {
  title: string
  kind: 'auto' | 'meting'
  /** Bij auto. */
  metric?: GoalMetric
  /** Bij trips: de organisatie. */
  organisation?: Organisation
  /** Kalenderjaar (auto). */
  year?: number
  target: number
  /** Bij meting: eenheid (vrije tekst, bijv. "kg") en of lager beter is (afvallen). */
  unit?: string
  lower?: boolean
  doneAt?: string | null
}

/** Een mijlpaal van een skill: afgevinkt met datum. */
export interface Milestone {
  id: string
  title: string
  doneAt: string | null
}

/**
 * Skill (skills.json.enc): iets dat Olivier oefent, met sessies (sessions.json.enc) en mijlpalen. `valueUnit` is wat een
 * sessie behalve minuten kan meten (bijv. "s" bij adem inhouden, "kreeften"); `best` zegt of de hoogste waarde telt
 * (adem inhouden) of de som (kreeften gevangen).
 */
export interface Skill extends SyncRecord {
  name: string
  valueUnit?: string
  best?: boolean
  milestones: Milestone[]
}

/**
 * Sessie (sessions.json.enc): één keer oefenen bij een skill (minuten en/of een waarde) of één meting bij een doel
 * (waarde). Losse records, zodat twee apparaten nooit elkaars sessies overschrijven.
 */
export interface Session extends SyncRecord {
  date: string
  skillId?: string
  goalId?: string
  minutes?: number
  value?: number
  note?: string
}

export type DocumentCategory = 'identiteit' | 'certificaten' | 'verzekering' | 'reis-visa' | 'werk-contracten' | 'financieel' | 'overig'
export const DOCUMENT_CATEGORIES: readonly DocumentCategory[] = ['certificaten', 'verzekering', 'reis-visa', 'werk-contracten', 'financieel', 'overig', 'identiteit']

/**
 * Document in de kluis (documents/index.json.enc, src/model/documents.ts). De echte naam staat alleen hier, in de
 * versleutelde index; het bestand zelf staat versleuteld in `documents/<fileId>.bin`, met een willekeurige UUID als
 * naam (regel 8). Een nieuw bestand voor hetzelfde document krijgt een nieuwe `fileId`.
 */
export interface VaultDocument extends SyncRecord {
  title: string
  category: DocumentCategory
  issuedAt?: string
  expiresAt?: string
  notes?: string
  mime: string
  size: number
  /** Ook zonder verbinding te openen: een versleutelde kopie blijft op het apparaat. */
  offline: boolean
  fileId: string
}

export type ApplicationStatus = 'idee' | 'gesolliciteerd' | 'gesprek' | 'aanbod' | 'aangenomen' | 'afgewezen' | 'ingetrokken'
export const APPLICATION_STATUSES: readonly ApplicationStatus[] = ['idee', 'gesolliciteerd', 'gesprek', 'aanbod', 'aangenomen', 'afgewezen', 'ingetrokken']
export type ProjectStatus = 'idee' | 'bezig' | 'gepauzeerd' | 'klaar'
export const PROJECT_STATUSES: readonly ProjectStatus[] = ['bezig', 'idee', 'gepauzeerd', 'klaar']

/** Sollicitatie: bedrijf, functie, status en de volgende actie met datum (die staat bij de termijnen). */
export interface Application extends SyncRecord {
  kind: 'sollicitatie'
  company: string
  role: string
  status: ApplicationStatus
  nextAction?: string
  nextDate?: string
  note?: string
}

/** Iemand uit het netwerk: alleen een voornaam, de rol en waar Olivier diegene ontmoette (geen contactgegevens). */
export interface Contact extends SyncRecord {
  kind: 'contact'
  firstName: string
  role?: string
  metAt?: string
}

/** Een ander project van Olivier, met de status en de volgende stap (zelf bijgehouden). */
export interface Project extends SyncRecord {
  kind: 'project'
  name: string
  status: ProjectStatus
  nextStep?: string
}

/** Carrière (career.json.enc, src/model/career.ts): sollicitaties, netwerk en projecten in één bestand. */
export type CareerRecord = Application | Contact | Project

/** Bij wie de rekening loopt: bepaalt alleen welk importformaat de app voorstelt. */
/** Aanbieder van een rekening; `bezit` is geen bank maar iets dat geld waard is (huis, boot, auto). */
export type AccountProvider = 'asn' | 'revolut' | 'bux' | 'degiro' | 'duo' | 'bezit' | 'overig'
export const ACCOUNT_PROVIDERS: readonly AccountProvider[] = ['asn', 'revolut', 'bux', 'degiro', 'duo', 'bezit', 'overig']
/** Soort rekening; een schuld (bijvoorbeeld de studieschuld) telt negatief mee in de netto waarde. */
/** `bezit`: een bezitting (huis, boot, auto) met een geschatte waarde per datum, zoals een stand. */
export type AccountKind = 'betaal' | 'spaar' | 'beleggen' | 'bezit' | 'schuld' | 'contant'
export const ACCOUNT_KINDS: readonly AccountKind[] = ['betaal', 'spaar', 'beleggen', 'bezit', 'schuld', 'contant']

/** Een rekening (accounts.json.enc, src/model/accounts.ts). Geen rekeningnummer, geen inloggegevens. */
export interface Account extends SyncRecord {
  name: string
  provider: AccountProvider
  kind: AccountKind
  currency: Currency
  /** jjjj-mm-dd: opgeheven; telt vanaf die dag niet meer mee. */
  closedAt?: string
  note?: string
}

/**
 * De stand van een rekening (balances.json.enc): één per rekening per maand, id `stand:<accountId>:<jjjj-mm>`, zodat
 * twee apparaten en een nieuwe import dezelfde maand samenvoegen. `date` is de dag waarop de stand gold; het bedrag
 * in de valuta van de rekening, negatief bij een schuld. Geen afzonderlijke mutaties, omschrijvingen of tegenrekeningen.
 */
export interface Balance extends SyncRecord {
  accountId: string
  date: string
  amount: number
  source: 'handmatig' | 'import'
}

/**
 * Eén opdracht in de geschiedenis (history.json.enc, docs/FUNDERING.md): welke records veranderden, met per veld de
 * waarde vooraf en erna. De prullenbak en "Terugzetten" werken hiermee; na 30 dagen gaat de inhoud weg.
 */
export interface HistoryEntry extends SyncRecord {
  /** Tijdstip van de opdracht. */
  at: string
  /** Naam van de opdracht (src/domain), bijvoorbeeld periodeVerwijderen. */
  command: string
  /** Apparaat-id (src/storage/device.ts), zoals in de commitberichten. */
  device?: string
  changes: HistoryChange[]
  /** Teruggezet (ongedaan gemaakt, of via de prullenbak) op dit tijdstip. */
  undoneAt?: string | null
}

export interface HistoryChange {
  path: string
  id: string
  /** Waarden vooraf van de velden die veranderden; null bij een nieuw record. */
  before: Record<string, unknown> | null
  /** Waarden erna van dezelfde velden; bij een nieuw record leeg (of alleen deletedAt). */
  after: Record<string, unknown>
  /** Velden die er vooraf niet waren (in `before` als null; JSON kent geen undefined). */
  unset?: string[]
}

/** Versleutelde bestanden in logboek-data en hun recordtype. */
/** Een blok van een scenario: aantal weken, inkomen per week (in de valuta van het blok) en optioneel kosten per week. */
export interface ScenarioBlock {
  id: string
  weeks: number
  /** Salaris plus fooi per week (wat oudere versies lezen; bij het stappenplan altijd de som van de twee hieronder). */
  incomePerWeek: number
  /** Stappenplan (schrijfversie 11): salaris en fooi per week apart. Ontbreken ze, dan is alles salaris. */
  salaryPerWeek?: number
  tipsPerWeek?: number
  currency: Currency
  /** Leeg: de gemiddelde kosten (de laatste twaalf weken plus de vaste lasten). */
  costsPerWeek?: number
  /**
   * Schrijfversie 13: N trips in de weken van het blok, evenredig verdeeld, met salaris en fooi per trip. Dan zijn
   * salaryPerWeek en tipsPerWeek (en incomePerWeek) het per-weekdeel daarvan, voor oudere versies.
   */
  trips?: number
  salaryPerTrip?: number
  tipsPerTrip?: number
}

/** Het doel van een scenario: waar sta ik op de einddatum, of wanneer haal ik een bedrag (en wat is daarvoor nodig). */
export type ScenarioGoal =
  | { kind: 'stand' }
  /** `measure`: netto waarde (standaard) of verdiend (salaris plus fooi opgeteld vanaf de start; schrijfversie 13). */
  | { kind: 'doel'; amount: number; by?: string; measure?: 'netto' | 'verdiend' }

/** Aannames van een scenario, allemaal in procent per jaar (of van het inkomen); leeg = 0, nooit verzonnen. */
export interface ScenarioAssumptions {
  /** Groei van de beleggingen (beleggen-rekeningen), % per jaar. */
  investmentGrowthPct?: number
  /** Groei van de bezittingen (huis, boot), % per jaar. */
  assetGrowthPct?: number
  /** Rente op de schulden, % per jaar (de schuld groeit ermee). */
  debtInterestPct?: number
  /** Deel van elk inkomen in de vooruitblik dat belegd wordt en meegroeit, % (0–100). */
  investPct?: number
}

/** Een eenmalige grote uitgave in een scenario (een auto, een dure vakantie). */
export interface ScenarioOneOff {
  id: string
  name: string
  /** jjjj-mm-dd */
  date: string
  amount: number
  currency: Currency
}

/**
 * Geld → Verwacht → Scenario (scenarios.json.enc): eigen blokken voor de weken ná de planning, aannames over groei en
 * rente, eenmalige uitgaven en een horizon. Het eerste blok begint op `startDate`, anders op de dag na het einde van de
 * planning; elk volgend blok direct na het vorige. `endDate`: kijk vooruit tot die dag (anders tot het einde van het
 * laatste blok of de laatste eenmalige uitgave).
 */
export interface Scenario {
  id: string
  name: string
  startDate?: string
  endDate?: string
  blocks: ScenarioBlock[]
  assumptions?: ScenarioAssumptions
  oneOffs?: ScenarioOneOff[]
  /** Stappenplan: de netto waarde bij de start in euro, zelf gekozen; leeg = de netto waarde van vandaag. */
  startValue?: number
  goal?: ScenarioGoal
  /** 2 = stappenplan: alles vanaf de begindatum in eigen blokken. Ontbreekt: een ouder scenario (blokken na de planning). */
  version?: 2
  updatedAt: string
  deletedAt: string | null
}

export interface Collections {
  'trips.json.enc': Trip
  'legs.json.enc': Leg
  'transactions.json.enc': Transaction
  'settings.json.enc': Settings
  'curricula.json.enc': Curriculum
  'students.json.enc': Student
  'plans.json.enc': WeekPlan
  'places.json.enc': Place
  'reminders.json.enc': Reminder
  'checklists.json.enc': Checklist
  'calendar.json.enc': CalendarDay
  'weekreviews.json.enc': WeekClosing
  'goals.json.enc': Goal
  'skills.json.enc': Skill
  'sessions.json.enc': Session
  'documents/index.json.enc': VaultDocument
  'career.json.enc': CareerRecord
  'accounts.json.enc': Account
  'balances.json.enc': Balance
  'fixedcosts.json.enc': FixedCost
  'claims.json.enc': Claim
  'periods.json.enc': StayPeriod
  'history.json.enc': HistoryEntry
  'scenarios.json.enc': Scenario
  'templates.json.enc': MessageTemplate
  'notes.json.enc': Note
}

export type CollectionPath = keyof Collections

export const COLLECTION_PATHS: readonly CollectionPath[] = [
  'trips.json.enc',
  'legs.json.enc',
  'transactions.json.enc',
  'settings.json.enc',
  'curricula.json.enc',
  'students.json.enc',
  'plans.json.enc',
  'places.json.enc',
  'reminders.json.enc',
  'checklists.json.enc',
  'calendar.json.enc',
  'weekreviews.json.enc',
  'goals.json.enc',
  'skills.json.enc',
  'sessions.json.enc',
  'documents/index.json.enc',
  'career.json.enc',
  'accounts.json.enc',
  'balances.json.enc',
  'fixedcosts.json.enc',
  'claims.json.enc',
  'periods.json.enc',
  'history.json.enc',
  'scenarios.json.enc',
  'templates.json.enc',
  'notes.json.enc',
]

export function newId(): string {
  return crypto.randomUUID()
}

/**
 * Eén milliseconde na een tijd: voor wat de app vanzelf vastlegt bij een bestaand record (een koers, archiveren). Zo wint
 * dat altijd van de vorige versie op dit apparaat, maar nooit van een echte wijziging die een ander apparaat intussen deed.
 */
export function justAfter(iso: string): string {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? new Date(ms + 1).toISOString() : new Date().toISOString()
}

/** Alleen het eerste woord van een ingetypte naam: een voornaam, nooit een achternaam (regel 14). */
export function firstNameOnly(text: string): string {
  return text.trim().split(/\s+/)[0] ?? ''
}

/**
 * Een opnieuw opgebouwd record met de velden die deze versie niet kent (geschreven door een nieuwere versie op een ander
 * apparaat) uit de vorige versie: bewerken in een oudere versie gooit die nooit weg. Velden in `known` beheert deze
 * versie zelf: ontbreken ze in `next`, dan zijn ze bewust gewist.
 */
export function keepUnknownFields<T extends object>(previous: object | undefined, next: T, known: readonly string[]): T {
  if (!previous) return next
  const extra = Object.fromEntries(Object.entries(previous).filter(([key]) => !known.includes(key)))
  return { ...extra, ...next }
}

