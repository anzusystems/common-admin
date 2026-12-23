import { openPage, reloadPage } from '@/domains/system/systemBar/utils/pageReload'
import { useSystemBar } from '@/domains/system/systemBar/composables/systemBar'

const RELOAD_KEY = 'anzu.appReloadAt'
const RELOAD_COOLDOWN = 30_000
/** How long a navigation waits for a reload to commit before it is aborted. */
export const RELOAD_VETO_GRACE = 3_000

let reloadRequested = false

/**
 * Reloads the page at most once per `RELOAD_COOLDOWN`, so a reload that does not take cannot loop.
 * Returns whether a reload is under way. `onReload` runs once per reload, while the document can still send a request.
 * `target` is the address to load instead of the current one.
 */
export function requestAppReload(onReload?: () => void, target?: string): boolean {
  if (reloadRequested) return true
  try {
    const lastReload = Number(sessionStorage.getItem(RELOAD_KEY)) || 0
    if (Date.now() - lastReload < RELOAD_COOLDOWN) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    // No stamp means no loop guard, which is still better than a dead tab.
  }
  reloadRequested = true
  // A beforeunload handler can veto the reload.
  setTimeout(() => {
    reloadRequested = false
  }, RELOAD_VETO_GRACE)
  onReload?.()
  if (target === undefined) reloadPage()
  else openPage(target)
  return true
}

export interface CheckForNewVersionOptions {
  /**
   * For an admin whose page holds work a reload would lose (DAM's running uploads). While it returns `true`, a new
   * version does not reload: the navigation goes on and the system bar keeps its link to load the new version.
   * The first navigation after it returns `false` reloads. Without it, the reload is never postponed.
   */
  postponeWhile?: () => boolean
  /**
   * The address the navigation goes to, usually `to.fullPath`. The new version opens there. Without it the page being
   * left is loaded again and the user has to click once more.
   */
  target?: string
}

/**
 * Reloads when `ASystemBar` has seen a new `appVersion` in `config.json`.
 * For a route guard: returns whether a reload is under way, and
 * the guard then holds the navigation for `RELOAD_VETO_GRACE`.
 */
export function checkForNewVersion(options: CheckForNewVersionOptions = {}): boolean {
  const { newVersion } = useSystemBar()
  if (!newVersion.value) return false
  if (options.postponeWhile?.()) return false
  return requestAppReload(undefined, options.target)
}
