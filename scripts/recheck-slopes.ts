// Recheck every Slopes puzzle with the current PIECES (round pieces included): prints the ids whose views no longer
// have exactly one answer.   npx tsx scripts/recheck-slopes.ts
import { readFileSync } from 'node:fs'
import { entryShape, type PuzzleFile } from '../src/core/generator'
import { exactViews } from '../src/core/exactViews'
import { solveShapes } from '../src/core/fastSolver'

const file: PuzzleFile = JSON.parse(readFileSync(new URL('../public/puzzles.json', import.meta.url), 'utf8'))
const slopes = file.puzzles.filter(p => p.set === 'slopes'), bad: string[] = []
for (const p of slopes) {
  const r = solveShapes(exactViews(entryShape(p), p.maxH), p.cols, p.rows, p.maxH, { limit: 2 })
  if (r.count !== 1 || r.gaveUp) { bad.push(p.id); console.log(`${p.id}: ${r.count} answers${r.gaveUp ? ' (gave up)' : ''}`) }
}
console.log(`${slopes.length} Slopes puzzles checked, ${bad.length} not unique`)
