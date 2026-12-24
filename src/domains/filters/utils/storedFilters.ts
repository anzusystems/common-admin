import { anzuUserFilterStorageKey } from '@/domains/anzuUser/filter/anzuUserFilter'
import { permissionGroupFilterStorageKey } from '@/domains/permission/group/filter/permissionGroupFilter'

const FILTER_KEY_PREFIXES = ['tableFilter_', anzuUserFilterStorageKey(''), permissionGroupFilterStorageKey('')]
const OWNER_KEY = 'anzu.storedFiltersOwner'

/** Removes the filters another user saved in this browser. Call it once the user is known, before a list loads. */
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
