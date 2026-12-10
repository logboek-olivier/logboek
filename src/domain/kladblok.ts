// Opdrachten voor het kladblok (Meer → Kladblok). Elke wijziging is een benoemde opdracht via `commit` (docs/FUNDERING.md).

import { deleteNote, saveNote } from '../model/notes'
import { opdracht, opdrachtMet } from './opdracht'

export const notitieOpslaan = opdrachtMet('notitieOpslaan', saveNote)
export const notitieVerwijderen = opdracht('notitieVerwijderen', deleteNote)
