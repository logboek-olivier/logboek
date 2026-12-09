// Opdrachten voor het weekritme (src/model/weekritme.ts). Elke wijziging is een benoemde opdracht via `commit`.

import { addRhythmOwn, moveRhythm, removeRhythmOwn, setRhythmDone, setRhythmSkipped } from '../model/weekritme'
import { opdracht, opdrachtMet } from './opdracht'

export const ritmeAfvinken = opdracht('ritmeAfvinken', setRhythmDone)
export const ritmeOverslaan = opdracht('ritmeOverslaan', setRhythmSkipped)
export const ritmeVerplaatsen = opdracht('ritmeVerplaatsen', moveRhythm)
export const ritmePuntToevoegen = opdrachtMet('ritmePuntToevoegen', addRhythmOwn)
export const ritmePuntVerwijderen = opdracht('ritmePuntVerwijderen', removeRhythmOwn)
