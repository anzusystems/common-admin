<script lang="ts" setup>
import { watchDebounced } from '@vueuse/core'
import { computed, getCurrentInstance, inject, onBeforeUnmount, type Ref, ref, watch } from 'vue'
import type { ValueObjectOption } from '@/shared/types/ValueObject'
import { cloneDeep, isArray, isBoolean, isNull, isUndefined } from '@/shared/utils/common'
import { useI18n } from 'vue-i18n'
import type { DocId, IntegerId } from '@/shared/types/common'
import {
  FilterConfigKey,
  FilterDataKey,
  FilterInnerConfigKey,
  FilterInnerDataKey,
  FilterSelectedKey,
  FilterSubmitResetCounterKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import { type FilterConfig, type FilterData, useFilterClearHelpers } from '@/domains/filters/composables/filterFactory'
import { isOneOf } from '@/shared/utils/enum'
import type { DatatableSortBy } from '@/domains/filters/datatable/utils/datatableColumns'
import { type Pagination, usePagination } from '@/domains/api/composables/pagination'
import { useAlerts } from '@/domains/system/composables/alerts'

type FetchItemsMinimalByIdsType = ((ids: IntegerId[]) => Promise<any[]>) | ((ids: DocId[]) => Promise<any[]>)

type FetchItemsMinimalType = (
  pagination: Ref<Pagination>,
  filterData: FilterData,
  filterConfig: FilterConfig
) => Promise<any[]>

const props = withDefaults(
  defineProps<{
    name: string
    fetchItemsMinimal: FetchItemsMinimalType
    fetchItemsMinimalByIds: FetchItemsMinimalByIdsType
    filterByField: string
    filterSortBy?: DatatableSortBy
    placeholder?: string | undefined
    prefetch?: 'hover' | 'focus' | 'mounted' | false
    searchMinChars?: number
    itemTitle?: string
    itemValue?: string
  }>(),
  {
    filterSortBy: null,
    placeholder: undefined,
    prefetch: false,
    searchMinChars: 2,
    itemTitle: 'name',
    itemValue: 'id',
  }
)
const emit = defineEmits<{
  (e: 'change'): void
}>()

const submitResetCounter = inject(FilterSubmitResetCounterKey)
const filterSelected = inject(FilterSelectedKey)
const filterConfig = inject(FilterConfigKey)
const filterData = inject(FilterDataKey)
const filterInnerConfig = inject(FilterInnerConfigKey)
const filterInnerData = inject(FilterInnerDataKey)

const componentName = getCurrentInstance()?.type.__name

if (
  isUndefined(submitResetCounter) ||
  isUndefined(filterSelected) ||
  isUndefined(filterData) ||
  isUndefined(filterConfig) ||
  isUndefined(filterInnerConfig) ||
  isUndefined(filterInnerData)
) {
  throw new Error(`[${componentName}] Incorrect provide/inject config.`)
}

if (
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterConfig.fields[props.name]) ||
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterData[props.name])
) {
  throw new Error(
    `[${componentName}] Incorrect filter config. ` +
      `Name is '${props.name}' and available options are ${Object.keys(filterData).join(', ')}.`
  )
}

if (
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterInnerConfig.fields[props.filterByField]) ||
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterInnerData[props.filterByField])
) {
  throw new Error(
    `[${componentName}] Incorrect filter inner config. ` +
      `FilterByField is '${props.filterByField}' and available options are ${Object.keys(filterInnerData).join(', ')}.`
  )
}

const selected = ref<any>([])
const search = ref('')
const autoFetchTimer: Ref<ReturnType<typeof setTimeout> | undefined> = ref(undefined)

const apiRequestCounter = ref(0)

const { t } = useI18n()

// The setup above throws unless the field is configured.
const filterConfigCurrent = computed(() => filterConfig.fields[props.name]!)

const label = computed(() => {
  return filterConfigCurrent.value.titleT ? t(filterConfigCurrent.value.titleT) : undefined
})

// eslint-disable-next-line vue/no-setup-props-reactivity-loss
const { pagination } = usePagination(
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isNull(props.filterSortBy) ? null : props.filterSortBy.key,
  props.filterSortBy?.order
)
const fetchedItems = ref<any[]>([])
const selectedItemsCache = ref<any[]>([])

const allItems = computed<ValueObjectOption<DocId | IntegerId>[]>(() => {
  const final = new Map()
  const finalRaw: Map<IntegerId | DocId, any> = new Map()
  selectedItemsCache.value.forEach((value) => {
    if (value.raw) {
      final.set(value.raw[props.itemValue], value.raw[props.itemTitle])
      finalRaw.set(value.raw[props.itemValue], cloneDeep(value.raw))
    } else {
      final.set(value[props.itemValue], value[props.itemTitle])
      finalRaw.set(value[props.itemValue], cloneDeep(value))
    }
  })
  fetchedItems.value.forEach((value) => {
    if (value.raw) {
      final.set(value.raw[props.itemValue], value.raw[props.itemTitle])
      finalRaw.set(value.raw[props.itemValue], cloneDeep(value.raw))
    } else {
      final.set(value[props.itemValue], value[props.itemTitle])
      finalRaw.set(value[props.itemValue], cloneDeep(value))
    }
  })
  return Array.from(final, ([key, value]) => {
    return { value: key, title: value, raw: finalRaw.get(key) }
  })
})

// Counts running requests (by ids, search, prefetch). The spinner stays on until the last one ends.
// A single flag let a read by ids hide the spinner of a search still running, and the reverse.
const requestsRunning = ref(0)
const loading = computed(() => requestsRunning.value > 0)

const { showErrorsDefault } = useAlerts()

const apiSearch = async (query: string, requestCounter: number) => {
  requestsRunning.value++
  filterInnerData[props.filterByField] = query
  try {
    const res = await props.fetchItemsMinimal(pagination, filterInnerData, filterInnerConfig)
    if (requestCounter === apiRequestCounter.value) fetchedItems.value = res
  } catch (e) {
    showErrorsDefault(e)
  } finally {
    requestsRunning.value--
  }
}

const findLocalDataByValues = (values: Array<DocId | IntegerId>) => {
  const found = allItems.value.filter((item: ValueObjectOption<string | number>) => values.includes(item.value))
  return ([] as ValueObjectOption<string | number>[]).concat(found)
}

const tryToLoadFromLocalData = async (newValue: string | number | Array<string | number>) => {
  let count = 1
  let foundItems: ValueObjectOption<string | number>[] = []
  if (isArray(newValue)) {
    count = newValue.length
    foundItems = findLocalDataByValues(newValue)
  } else {
    foundItems = findLocalDataByValues([newValue])
  }
  selectedItemsCache.value = foundItems
  return foundItems.length === count
}

const autoFetched = ref(false)

const clearAutoFetchTimer = () => {
  clearTimeout(autoFetchTimer.value)
  autoFetchTimer.value = undefined
}

onBeforeUnmount(clearAutoFetchTimer)

const autoFetch = async () => {
  clearAutoFetchTimer()
  if (autoFetched.value === true) return
  autoFetched.value = true
  requestsRunning.value++
  try {
    const res = await props.fetchItemsMinimal(pagination, filterInnerData, filterInnerConfig)
    if (apiRequestCounter.value === 0) fetchedItems.value = res
  } catch (e) {
    showErrorsDefault(e)
  } finally {
    requestsRunning.value--
  }
}

const onFocus = () => {
  if (props.prefetch === false) return
  clearAutoFetchTimer()
  autoFetch()
}

const onMouseEnter = () => {
  if (props.prefetch === 'focus' || props.prefetch === false) return
  clearAutoFetchTimer()
  autoFetch()
}

const singleItemSelectedTitle = computed(() => {
  if (!filterConfigCurrent.value.multiple && selectedItemsCache.value[0]) {
    return selectedItemsCache.value[0].title
  }
  return undefined
})

// Clearing the field first emits a `null` search. Reading its length threw when the field had no focus.
// The search Vuetify empties when the field loses its focus is taken too: the
// options fetched for it stayed and a filter of one value opened with them.
const onSearchUpdate = (query: string | null) => {
  const text = query ?? ''
  if (singleItemSelectedTitle.value === text) return
  search.value = text
}

const onSelectedUpdate = (newValue: any) => {
  filterConfig.touched = true
  let final: null | string | number | string[] | number[] = null
  if (isArray(newValue)) {
    final = newValue.map((item: any) => item.value) as string[] | number[]
  } else if (!isNull(newValue)) {
    final = newValue.value
  }
  filterData[props.name] = final
  emit('change')
}

// Clearing empties the filter in one step and fetches the list once for an empty search through the search counter.
// So the auto-fetch for an empty filter is not needed. A single-value filter cleared
// onto its default does not change for its watcher, so its value is shown again here.
const onClickClear = () => {
  clearField()
  clearAutoFetchTimer()
  autoFetched.value = true
  const value = filterData[props.name]
  if (!isEmptyValue(value) && value === watchedValue) {
    showValue(value as string | number | Array<string | number>, ++watchRun)
  }
  apiRequestCounter.value++
  apiSearch('', apiRequestCounter.value)
}

const placeholderComputed = computed(() => {
  if (!isUndefined(props.placeholder)) return props.placeholder
  if (filterConfigCurrent.value.variant === 'startsWith') return t('common.model.filterPlaceholder.startsWith')
  if (filterConfigCurrent.value.variant === 'eq') return t('common.model.filterPlaceholder.eq')
  if (filterConfigCurrent.value.variant === 'search') return t('common.model.filterPlaceholder.contains')
  return ''
})

const { clearOne } = useFilterClearHelpers()

const clearField = () => {
  clearOne(props.name, filterData, filterConfig)
  filterSelected.value.delete(props.name)
}

const updateFilterSelected = (
  newValue: ValueObjectOption<string | number> | ValueObjectOption<string | number>[] | null
) => {
  filterSelected.value.delete(props.name)
  if ((isArray(newValue) && newValue.length === 0) || isNull(newValue)) {
    filterSelected.value.delete(props.name)
    return
  }
  if (isArray(newValue)) {
    filterSelected.value.set(
      props.name,
      newValue.map((item) => ({ title: item.title, value: item.value }))
    )
    return
  }
  filterSelected.value.set(props.name, [{ title: newValue.title, value: newValue.value }])
}

const isEmptyValue = (value: unknown) => isNull(value) || isUndefined(value) || (isArray(value) && value.length === 0)

/** The value of the filter its watcher (below) saw last. */
let watchedValue: unknown

// A value put into the field (`showValue`) applies only while it is the latest one. Otherwise the slower read
// by ids of an older value (a restored filter, then another) put back its label over the newer one, or over a clear.
let watchRun = 0

/** Puts a value of the filter into the field and the chips: from the items it has, or read by their ids. */
const showValue = async (newValue: string | number | Array<string | number>, run: number) => {
  const found = await tryToLoadFromLocalData(newValue)
  if (run !== watchRun) return
  if (found) {
    selected.value = selectedItemsCache.value.map((item) => ({
      title: item.title,
      value: item.value,
    }))
    updateFilterSelected(selected.value)
    return
  }
  if (isArray(newValue)) {
    requestsRunning.value++
    try {
      const items = await props.fetchItemsMinimalByIds(newValue as Array<IntegerId & DocId>)
      if (run !== watchRun) return
      selectedItemsCache.value = items
      selected.value = selectedItemsCache.value.map((item) => ({
        title: item.title,
        value: item.value,
      }))
      updateFilterSelected(selected.value)
    } catch (e) {
      showErrorsDefault(e)
    } finally {
      requestsRunning.value--
    }
    return
  }
  requestsRunning.value++
  try {
    const items = await props.fetchItemsMinimalByIds([newValue as DocId & IntegerId])
    if (run !== watchRun) return
    selectedItemsCache.value = items
    selected.value = selectedItemsCache.value.map((item) => ({
      title: item.title,
      value: item.value,
    }))[0]
    updateFilterSelected(selected.value)
  } catch (e) {
    showErrorsDefault(e)
  } finally {
    requestsRunning.value--
  }
}

watch(
  () => filterData[props.name],
  async (newValue, oldValue) => {
    watchedValue = newValue
    if (newValue === oldValue || isBoolean(newValue)) return
    const run = ++watchRun
    if (isEmptyValue(newValue)) {
      selectedItemsCache.value = []
      if (filterConfigCurrent.value.multiple) {
        selected.value = []
      } else {
        selected.value = null
      }
      updateFilterSelected(selected.value)
      if (autoFetched.value === true || isOneOf(props.prefetch, ['hover', 'focus', false])) return
      // One pending auto-fetch at a time: a second empty value would otherwise orphan the first timer.
      clearAutoFetchTimer()
      autoFetchTimer.value = setTimeout(() => {
        autoFetch()
      }, 3000)
      return
    }
    await showValue(newValue as string | number | Array<string | number>, run)
  },
  { immediate: true }
)

/** Whether the field shows labels of exactly this value, in any order. */
const showsValue = (value: unknown) => {
  const shown = (isArray(selected.value) ? selected.value : isEmptyValue(selected.value) ? [] : [selected.value]).map(
    (item: ValueObjectOption<string | number>) => String(item.value)
  )
  const values = isArray(value) ? value : isEmptyValue(value) ? [] : [value]
  return shown.length === values.length && values.every((item) => shown.includes(String(item)))
}

// A reset or a bookmark drops the chips, and a value it leaves unchanged runs no watcher. The labels already read are
// put back only while they name the value; a value still being read gets its chip when the read ends.
watch(submitResetCounter, () => {
  if (showsValue(filterData[props.name])) updateFilterSelected(selected.value)
})

watchDebounced(
  search,
  (newValue: string | null, oldValue: string | null) => {
    const query = newValue ?? ''
    if (query === (oldValue ?? '')) return
    if (query.length > 0 && query.length < props.searchMinChars) return
    apiRequestCounter.value++
    // An emptied search offers what an unsearched field does, not the options of the search left.
    if (query.length === 0 && props.prefetch === false) {
      fetchedItems.value = []
      return
    }
    apiSearch(query, apiRequestCounter.value)
  },
  { debounce: 300 }
)
</script>

<template>
  <VAutocomplete
    v-model="selected"
    :items="allItems"
    no-filter
    :placeholder="placeholderComputed"
    :multiple="filterConfigCurrent.multiple"
    :clearable="!filterConfigCurrent.mandatory"
    :label="label"
    :chips="filterConfigCurrent.multiple"
    :loading="loading"
    hide-details
    return-object
    autocomplete="off"
    @update:search="onSearchUpdate"
    @update:model-value="onSelectedUpdate"
    @focus="onFocus"
    @mouseenter="onMouseEnter"
    @click:clear="onClickClear"
  >
    <!-- @vue-skip -->
    <template #item="{ props: itemProps, internalItem: itemItem }">
      <slot
        name="item"
        :item="itemItem"
        :props="itemProps"
      >
        <VListItem
          v-bind="itemProps"
          :title="itemItem.raw.title"
          :subtitle="itemItem.raw.subtitle"
        />
      </slot>
    </template>
    <!-- @vue-skip -->
    <template #chip="{ props: chipProps, internalItem: chipItem }">
      <slot
        name="chip"
        :props="chipProps"
        :item="chipItem"
      >
        <VChip
          v-bind="chipProps"
          close-label="common.button.remove"
          :text="chipItem.title"
        />
      </slot>
    </template>
  </VAutocomplete>
</template>
