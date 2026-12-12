import { mountFitBench } from '../src/fit.ts'
import type { FitBook } from '../src/fit.ts'
const key = 'home-of-woods.fit.v1'
let saved: FitBook | undefined
try {
  saved = JSON.parse(localStorage.getItem(key) ?? 'null') ?? undefined
} catch {
  /* Storage can be unavailable in a local file. */
}
const host = mountFitBench(document.querySelector('main')!, {
  saved,
  save(book) {
    try {
      localStorage.setItem(key, JSON.stringify(book))
    } catch {
      document.title = '木作间 · 本次会话'
    }
  },
})
document.addEventListener('visibilitychange', () => host.setPaused(document.hidden))
