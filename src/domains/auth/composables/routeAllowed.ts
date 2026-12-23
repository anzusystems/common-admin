import { type RouteParamsRawGeneric, useRouter } from 'vue-router'
import type { AclValue } from '@/domains/auth/types/Permission'
import { getSystemFromAcl, useAuthHelpers } from '@/domains/auth/composables/defineAuth'
import { useAuthStore } from '@/domains/auth/store/authStore'
import { isArray, isUndefined } from '@/shared/utils/common'

/**
 * Whether the current user may open a page, read from its `meta.requiredPermissions`, for a link to it.
 * Refuses only what is known: a page without the meta, an unknown page and a permission of a system whose user
 * is not loaded yet count as allowed, and the route guard decides.
 */
export function useRouteAllowed() {
  // `undefined` in a component mounted without a router.
  const router = useRouter() as ReturnType<typeof useRouter> | undefined
  const authStore = useAuthStore()
  const { canSafeHelper } = useAuthHelpers<AclValue>()

  const requiredPermissions = (name: string, params: RouteParamsRawGeneric): AclValue[] => {
    try {
      const required = router?.resolve({ name, params }).meta?.requiredPermissions
      return isArray(required) ? (required as AclValue[]) : []
    } catch {
      return []
    }
  }

  return (name: string, params: RouteParamsRawGeneric = {}): boolean => {
    const required = requiredPermissions(name, params)
    if (required.some((acl) => isUndefined(authStore.isCurrentUserLoadedBySystem(getSystemFromAcl(acl))))) return true
    return canSafeHelper(required)
  }
}
