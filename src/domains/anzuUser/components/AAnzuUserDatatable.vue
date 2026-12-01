<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, provide, useSlots, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { useI18n } from 'vue-i18n'
import type { AxiosInstance } from 'axios'
import { useDebounceFn } from '@vueuse/core'
import ABooleanValue from '@/domains/ui/components/ABooleanValue.vue'
import ADatatableConfigButton from '@/domains/filters/datatable/components/ADatatableConfigButton.vue'
import ADatetime from '@/domains/ui/datetime/components/ADatetime.vue'
import ATableCopyIdButton from '@/domains/ui/buttons/table/components/ATableCopyIdButton.vue'
import ACachedChip from '@/domains/cached/components/ACachedChip.vue'
import type { AxiosClientFn } from '@/domains/api/utils/client'
import ADatatableOrdering from '@/domains/filters/datatable/components/ADatatableOrdering.vue'
import ADatatablePagination from '@/domains/filters/datatable/components/ADatatablePagination.vue'
import { createDatatableColumnsConfig } from '@/domains/filters/datatable/composables/createDatatableColumnsConfig'
import {
  useFilterHelpers,
  type FilterStoreIdentifier,
  type MakeFilterOption,
} from '@/domains/filters/composables/filterFactory'
import { DatatablePaginationKey, FilterConfigKey, FilterDataKey } from '@/domains/filters/utils/filterInjectionKeys'
import { usePagination } from '@/domains/api/composables/pagination'
import AAnzuUserFilter from '@/domains/anzuUser/components/AAnzuUserFilter.vue'
import { useAnzuUserActions } from '@/domains/anzuUser/composables/anzuUserActions'
import { ANZU_USER_ENTITY } from '@/domains/anzuUser/api/anzuUserApi'
import { anzuUserFilterStorageKey, useAnzuUserListFilter } from '@/domains/anzuUser/filter/anzuUserFilter'
import { usePermissionConfigActions } from '@/domains/permission/config/composables/permissionConfigActions'
import { useCachedPermissionGroups } from '@/domains/permission/group/composables/cachedPermissionGroups'
import { PERMISSION_GROUP_ENDPOINT } from '@/domains/permission/group/api/permissionGroupApi'
import type { AnzuUser } from '@/shared/types/AnzuUser'
import type { IntegerIdNullable } from '@/shared/types/common'

type DatatableItem = AnzuUser

const props = withDefaults(
  defineProps<{
    client: AxiosClientFn
    system: string
    entity?: string | undefined
    endPoint?: string | undefined
    detailRoute: (user: AnzuUser) => RouteLocationRaw
    editRoute: (user: AnzuUser) => RouteLocationRaw
    /** Already-evaluated ACL of the owning system. */
    canUpdate?: boolean
    /** The permission-group endpoint, which is not the user one. */
    permissionGroupEndPoint?: string
    /**
     * Extra columns the app draws through `#systemColumns`, appended after the shared ones.
     * A bare key takes its header from `common.anzuUser.model.*`, which has
     * no system keys. So a system column passes its title already translated.
     */
    systemColumns?: Array<string | { key: string; title: string }>
    /**
     * Optional impersonation. Left unset, nothing is drawn.
     * A callback rather than a path, because the mechanisms differ: cms posts to `/adm/users/{id}/impersonate` and
     * gets a JWT, blog opens the public site with `window.open`. Only the cms one reaches this shared component.
     */
    impersonate?: ((user: AnzuUser) => void) | undefined
    canImpersonate?: boolean
    /**
     * What "Most recent" and "Oldest" sort by. cms ids grow with creation, so `id` serves.
     * dam ids come from the SSO, not in creation order, so dam passes `createdAt`.
     */
    orderingVariant?: 'id' | 'createdAt'
    /**
     * Filter fields this system adds to the shared three.
     * Not part of the shared list because the systems differ: cms adds `allowedSites`, Content Hub `consumerClients`,
     * dam `lastName`, and each picks its groups (`memberOf`) from its own backend.
     * A plain field is drawn by the generic renderer. A field that
     * needs a remote autocomplete comes in through `#filter.<name>`.
     */
    filterFields?: readonly MakeFilterOption[]
    /**
     * Saved filters are stored per user, so both props are needed for the button to appear. Only cms and dam use them.
     */
    filterClient?: (() => AxiosInstance) | undefined
    filterUserId?: IntegerIdNullable | undefined
    /** Where the filter files its saved bookmarks. */
    filterStore?: FilterStoreIdentifier | undefined
  }>(),
  {
    entity: undefined,
    endPoint: undefined,
    permissionGroupEndPoint: PERMISSION_GROUP_ENDPOINT,
    canUpdate: false,
    systemColumns: () => [],
    impersonate: undefined,
    canImpersonate: false,
    orderingVariant: 'id',
    filterFields: () => [],
    filterClient: undefined,
    filterUserId: undefined,
    filterStore: undefined,
  }
)

const emit = defineEmits<{
  (e: 'rowClick', user: AnzuUser): void
}>()

/* eslint-disable vue/no-setup-props-reactivity-loss */
const { t } = useI18n()
const { filterConfig, filterData } = useAnzuUserListFilter(props.system, props.filterFields)
provide(FilterConfigKey, filterConfig)
provide(FilterDataKey, filterData)

const { fetchAnzuUserList, cancelAnzuUserList, anzuUserList, loadingAnzuUserList, datatableHiddenColumns } =
  useAnzuUserActions({
    client: props.client,
    system: props.system,
    entity: props.entity,
    endPoint: props.endPoint,
  })

// No `entity` here on purpose: this one reads the permission config, which is its own resource.
// `props.entity` names the user.
const { translatePermission } = usePermissionConfigActions({
  client: props.client,
  system: props.system,
})

/**
 * Group titles for the column, resolved against this system's own cache.
 * Drawn here rather than left to a slot, so the column is not left empty in every app.
 * The cache is keyed per system because the same id is a different group in each backend.
 * An app can still override the chip through the slot.
 */
const { addToCachedPermissionGroups, fetchCachedPermissionGroups, getCachedPermissionGroup } =
  useCachedPermissionGroups({
    client: props.client,
    system: props.system,
    endPoint: props.permissionGroupEndPoint,
  })

const { resetFilter, submitFilter, loadStoredFilters } = useFilterHelpers(filterData, filterConfig, {
  storeFiltersLocalStorage: anzuUserFilterStorageKey(props.system),
})

const { pagination } = usePagination(props.orderingVariant)
provide(DatatablePaginationKey, pagination)

const { columnsVisible, columnsAll, columnsHidden } = createDatatableColumnsConfig(
  [
    { key: 'id' },
    { key: 'email' },
    { key: 'enabled' },
    { key: 'roles' },
    { key: 'permissionGroups' },
    { key: 'permissions' },
    ...props.systemColumns.map((column) => (typeof column === 'string' ? { key: column } : column)),
    { key: 'createdAt' },
    { key: 'modifiedAt' },
  ],
  datatableHiddenColumns,
  'common',
  ANZU_USER_ENTITY,
  { storeColumnsLocalStorage: `table_common_anzuUser_${props.system}` }
)
/* eslint-enable vue/no-setup-props-reactivity-loss */

const getList = useDebounceFn(async () => {
  await fetchAnzuUserList(pagination, filterData, filterConfig)
})

watch(anzuUserList, (users) => {
  users.forEach((user) => addToCachedPermissionGroups(user.permissionGroups))
  void fetchCachedPermissionGroups()
})

const systemColumnKeys = computed(() =>
  props.systemColumns.map((column) => (typeof column === 'string' ? column : column.key))
)

// `#filter.allowedSites` here becomes `#item.allowedSites` inside the
// filter. That is the name `AFilterWrapper` renders a field's widget under.
// The prefix keeps field slots apart from this table's own `item.*` columns.
const slots = useSlots()
const FILTER_SLOT_PREFIX = 'filter.'
const filterSlotNames = computed(() =>
  Object.keys(slots)
    .filter((name) => name.startsWith(FILTER_SLOT_PREFIX))
    .map((name) => name.slice(FILTER_SLOT_PREFIX.length))
)

const submitFilterAction = () => submitFilter(pagination, getList)
const resetFilterAction = () => resetFilter(pagination, getList)

const onRowClick = (_event: unknown, { item }: { item: DatatableItem }) => {
  if (item.id) emit('rowClick', item)
}

onMounted(() => {
  loadStoredFilters(pagination, getList)
})

onBeforeUnmount(() => {
  getList.cancel()
  cancelAnzuUserList()
})

defineExpose({
  refresh: getList,
  resetFilter: resetFilterAction,
  submitFilter: submitFilterAction,
})
</script>

<template>
  <div>
    <AAnzuUserFilter
      v-model:datatable-hidden-columns="columnsHidden"
      :client="filterClient"
      :user-id="filterUserId"
      :store="filterStore"
      @submit="submitFilterAction"
      @reset="resetFilterAction"
    >
      <template
        v-for="name in filterSlotNames"
        :key="name"
        #[`item.${name}`]="slotProps"
      >
        <slot
          :name="`${FILTER_SLOT_PREFIX}${name}`"
          v-bind="slotProps ?? {}"
        />
      </template>
    </AAnzuUserFilter>
    <div>
      <div class="d-flex align-center">
        <VSpacer />
        <ADatatableOrdering
          :variant="orderingVariant"
          @sort-by-change="submitFilterAction"
        />
        <ADatatableConfigButton
          v-model:columns-hidden="columnsHidden"
          :columns-all="columnsAll"
        />
      </div>
      <VDataTableServer
        class="a-datatable"
        :headers="columnsVisible"
        :items="anzuUserList"
        :items-length="anzuUserList.length"
        :loading="loadingAnzuUserList"
        item-value="id"
        @click:row="onRowClick"
      >
        <template #item.enabled="{ item }: { item: DatatableItem }">
          <ABooleanValue
            chip
            :value="item.enabled"
          />
        </template>
        <template #item.roles="{ item }: { item: DatatableItem }">
          <VChip
            v-for="role in item.roles"
            :key="role"
            class="mr-1 mb-1"
          >
            {{ translatePermission('roles', role) }}
          </VChip>
        </template>
        <template #item.permissionGroups="{ item }: { item: DatatableItem }">
          <slot
            name="permissionGroups"
            :ids="item.permissionGroups"
          >
            <ACachedChip
              v-for="permissionGroupId in item.permissionGroups"
              :id="permissionGroupId"
              :key="permissionGroupId"
              container-class="d-inline-flex mr-1 mb-1"
              :get-cached-fn="getCachedPermissionGroup"
              display-text-path="title"
              route=""
              disable-click
            />
          </slot>
        </template>
        <template #item.permissions="{ item }: { item: DatatableItem }">
          <VChip>{{ Object.keys(item.permissions).length }}</VChip>
        </template>
        <template
          v-for="column in systemColumnKeys"
          :key="column"
          #[`item.${column}`]="{ item }: { item: DatatableItem }"
        >
          <slot
            name="systemColumns"
            :column="column"
            :user="item"
          />
        </template>
        <template #item.createdAt="{ item }: { item: DatatableItem }">
          <ADatetime :date-time="item.createdAt" />
          <template v-if="$slots.createdBy">
            <br />
            <slot
              :id="item.createdBy"
              name="createdBy"
            />
          </template>
        </template>
        <template #item.modifiedAt="{ item }: { item: DatatableItem }">
          <ADatetime :date-time="item.modifiedAt" />
          <template v-if="$slots.modifiedBy">
            <br />
            <slot
              :id="item.modifiedBy"
              name="modifiedBy"
            />
          </template>
        </template>
        <template #item.actions="{ item }: { item: DatatableItem }">
          <div
            v-if="item.id"
            class="d-flex justify-end"
          >
            <ATableCopyIdButton :id="item.id" />
            <VBtn
              :to="detailRoute(item)"
              class="ml-1"
              icon="mdi-information-outline"
              :aria-label="t('common.button.detail')"
              size="x-small"
              variant="text"
            />
            <VBtn
              v-if="canUpdate"
              :to="editRoute(item)"
              class="ml-1"
              icon="mdi-pencil"
              :aria-label="t('common.button.edit')"
              size="x-small"
              variant="text"
            />
            <!-- A disabled account cannot sign in, so it cannot be signed in as either. -->
            <VBtn
              v-if="impersonate && canImpersonate"
              :disabled="!item.enabled"
              class="ml-1"
              icon="mdi-account-switch"
              :aria-label="t('common.anzuUser.table.impersonate')"
              size="x-small"
              variant="text"
              data-cy="user-impersonate"
              @click.stop="impersonate(item)"
            />
            <slot
              name="rowActions"
              :user="item"
            />
          </div>
        </template>
        <template #bottom>
          <ADatatablePagination @change="getList" />
        </template>
      </VDataTableServer>
    </div>
  </div>
</template>
