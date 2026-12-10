import type { AxiosInstance } from 'axios'
import { useApiFetchList } from '@/domains/api/composables/useApiFetchList'
import { usePagination } from '@/domains/api/composables/pagination'
import { SortOrder } from '@/domains/api/types/SortOrder'
import type { IntegerId } from '@/shared/types/common'
import type {
  UserAdminConfig,
  UserAdminConfigLayoutTypeType,
  UserAdminConfigTypeType,
} from '@/domains/filters/bookmarks/types/UserAdminConfig'
import { useUserAdminConfigInnerFilter } from '@/domains/filters/bookmarks/filter/UserAdminConfigFilter'
import { useApiCommand, useApiRequest } from '@/domains/api/composables/useApiRequest'

export const END_POINT = '/adm/v1/user-admin-config'
const ENTITY = 'userAdminConfig'
const OWN_PAGE_SIZE = 20

/** Names the row a user keeps of one kind of config for one resource and layout: the one without a `customName`. */
export interface UserAdminConfigOwn {
  user: IntegerId
  configType: UserAdminConfigTypeType
  layoutType: UserAdminConfigLayoutTypeType
  systemResource: string
}

export interface FetchOwnUserAdminConfigParams {
  signal?: AbortSignal
  /** `false`: a failure is still thrown but not sent to the api error logger. */
  report?: boolean
}

export function useUserAdminConfigApi(
  client: () => AxiosInstance,
  system: string,
  entity: string = ENTITY,
  endPoint: string = END_POINT
) {
  const useFetchUserAdminConfigList = () =>
    useApiFetchList<UserAdminConfig>({ client, system, entity, urlTemplate: END_POINT })

  /**
   * The user's own row of a config, `null` when there is none. The rows are read page by page until it is found.
   * The empty `customName` is picked here, as the query builder leaves an empty filter out and named rows
   * (bookmarks) come back too.
   */
  const fetchOwnUserAdminConfig = async <TData = UserAdminConfig['data']>(
    own: UserAdminConfigOwn,
    params: FetchOwnUserAdminConfigParams = {}
  ): Promise<UserAdminConfig<TData> | null> => {
    const { execute } = useApiFetchList<UserAdminConfig>({ client, system, entity, urlTemplate: endPoint })
    const { pagination, incrementPage } = usePagination('id', SortOrder.Asc, { rowsPerPage: OWN_PAGE_SIZE })
    const { filterData, filterConfig } = useUserAdminConfigInnerFilter(system, entity)
    filterData.user = own.user
    filterData.configType = own.configType
    filterData.layoutType = own.layoutType
    filterData.systemResource = own.systemResource

    for (;;) {
      const items = await execute(pagination, filterData, filterConfig, params)
      // All checked here too: a backend that does not know a filter value may leave it out, and a row of another
      // kind would then be taken and overwritten.
      const found = items.find(
        (item) =>
          (item.customName ?? '') === '' &&
          item.user === own.user &&
          item.configType === own.configType &&
          item.layoutType === own.layoutType &&
          item.systemResource === own.systemResource
      )
      if (found) return found as UserAdminConfig<TData>
      if (items.length < OWN_PAGE_SIZE || pagination.value.hasNextPage === false) return null
      incrementPage()
    }
  }

  const fetchUserAdminConfig = (id: IntegerId) => {
    const { execute } = useApiRequest<UserAdminConfig>({
      client,
      method: 'GET',
      system,
      entity,
    })
    return execute({ urlTemplate: endPoint + '/:id', urlParams: { id } })
  }

  const createUserAdminConfig = (data: UserAdminConfig) => {
    const { execute } = useApiRequest<UserAdminConfig, UserAdminConfig>({
      client,
      method: 'POST',
      system,
      entity,
    })
    return execute({ urlTemplate: endPoint, body: data })
  }

  const updateUserAdminConfig = (id: IntegerId, data: UserAdminConfig) => {
    const { execute } = useApiRequest<UserAdminConfig, UserAdminConfig>({
      client,
      method: 'PUT',
      system,
      entity,
    })
    return execute({ urlTemplate: endPoint + '/:id', urlParams: { id }, body: data })
  }

  const deleteUserAdminConfig = (id: IntegerId) => {
    const { execute } = useApiCommand({ client, method: 'DELETE', system, entity })
    return execute({ urlTemplate: endPoint + '/:id', urlParams: { id } })
  }

  const updateUserAdminConfigPositions = (ids: IntegerId[]) => {
    const { execute } = useApiCommand<{ userAdminConfigs: IntegerId[] }>({ client, method: 'PATCH', system, entity })
    return execute({
      urlTemplate: endPoint + '/update-positions',
      body: { userAdminConfigs: ids },
    })
  }

  return {
    useFetchUserAdminConfigList,
    fetchOwnUserAdminConfig,
    fetchUserAdminConfig,
    createUserAdminConfig,
    updateUserAdminConfig,
    deleteUserAdminConfig,
    updateUserAdminConfigPositions,
  }
}
