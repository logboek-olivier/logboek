import { ChevronDown, ChevronUp } from 'lucide-react'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { Icon } from './Icon'

// Periodepagina compact: elk onderdeel (weekritme, route en dagen, mensen, lesweek, berichten, lijsten, geld, notities)
// is één regel met de naam en een korte samenvatting; een tik klapt alleen dat onderdeel open. Wat open staat, onthoudt
// het apparaat per onderdeel (`localStorage`, niet gesynct), zodat een onderdeel dat Olivier elke dag gebruikt open blijft.

export type FoldId = 'ritme' | 'route' | 'mensen' | 'lesweek' | 'berichten' | 'lijsten' | 'geld' | 'notities'

export const FOLD_KEY = 'logboek-periode-open'

/** Binnen een ingeklapt onderdeel laten de onderdelen hun eigen kop weg: de regel van het onderdeel is de kop. */
const InFold = createContext(false)

export function useInFold(): boolean {
  return useContext(InFold)
}

function readOpen(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeOpen(id: FoldId, open: boolean) {
  const set = readOpen()
  if (open) set.add(id)
  else set.delete(id)
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify([...set]))
  } catch {
    // Geen opslag: dan alleen voor nu.
  }
}

export function Fold({ id, title, summary, heading: Heading, children }: { id: FoldId; title: string; summary?: string; heading: 'h2' | 'h3'; children: ReactNode }) {
  const [open, setOpen] = useState(() => readOpen().has(id))
  function toggle() {
    writeOpen(id, !open)
    setOpen(!open)
  }
  return (
    <div className={`section fold${open ? ' is-open' : ''}`} data-fold={id}>
      <div className="fold-head">
        <Heading className="fold-title">
          <button type="button" aria-expanded={open} onClick={toggle}>
            {title}
          </button>
        </Heading>
        {summary && <span className="muted small fold-summary">{summary}</span>}
        <Icon icon={open ? ChevronUp : ChevronDown} />
      </div>
      {open && (
        <InFold.Provider value={true}>
          <div className="fold-body stack">{children}</div>
        </InFold.Provider>
      )}
    </div>
  )
}
