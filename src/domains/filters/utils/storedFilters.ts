import { anzuUserFilterStorageKey } from '@/domains/anzuUser/filter/anzuUserFilter'
import { permissionGroupFilterStorageKey } from '@/domains/permission/group/filter/permissionGroupFilter'

// The last two are the shared lists of users and of permission groups.
const FILTER_KEY_PREFIXES = ['tableFilter_', anzuUserFilterStorageKey(''), permissionGroupFilterStorageKey('')]
const OWNER_KEY = 'anzu.storedFiltersOwner'

/**
 * Keeps the filters saved in this browser with the user who saved them: another user's are removed.
 * Call it at start-up, once the signed-in user is known and before a list loads. The same user finds
 * their filters again after a sign-out. Filters saved before the owner was kept go to the first user who comes.
 */
export const claimStoredFilters = (owner: string | number): void => {
  try {
    const previous = localStorage.getItem(OWNER_KEY)
    if (previous === String(owner)) return
    if (previous !== null) {
      Object.keys(localStorage)
        .filter((key) => FILTER_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)))
        .forEach((key) => localStorage.removeItem(key))
    }
    localStorage.setItem(OWNER_KEY, String(owner))
  } catch {
    // Blocked or full storage: nothing is saved there either.
  }
}
