import { type RouteParamsRawGeneric, useRouter } from 'vue-router'
import type { AclValue } from '@/domains/auth/types/Permission'
import { getSystemFromAcl, useAuthHelpers } from '@/domains/auth/composables/defineAuth'
import { useAuthStore } from '@/domains/auth/store/authStore'
import { isArray, isUndefined } from '@/shared/utils/common'

/**
 * Whether the user may open a page, by its `meta.requiredPermissions`. What is not known yet counts as allowed:
 * the route guard decides.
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
