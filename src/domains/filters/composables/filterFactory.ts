import { getCurrentInstance, onBeforeUnmount, onMounted, provide, reactive, type Ref, toRaw } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { datatablePageKey, useDatatablePageStore } from '@/domains/system/store/datatablePageStore'
import {
  DatatablePageInViewKey,
  DatatablePageStoreKey,
  DatatablePaginationKey,
  FilterConfigKey,
  FilterDataKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import {
  cloneDeep,
  isArray,
  isBoolean,
  isEmptyArray,
  isEmptyObject,
  isNull,
  isNumber,
  isObject,
  isString,
  isUndefined,
} from '@/shared/utils/common'
import type { AnyFn } from '@vueuse/core'
import type { Pagination } from '@/domains/api/composables/pagination'
import { type DatatableSortBy } from '@/domains/filters/datatable/utils/datatableColumns'
import { SortOrder } from '@/domains/api/types/SortOrder'
import { stringToBooleanExact, stringToNumber } from '@/shared/utils/string'
import type { ValueObjectOption } from '@/shared/types/ValueObject'

export type FilterStoreIdentifier = { system: string; subject: string }

const SORT_URL_PARAM = '_sort'
// The page is kept with its rows per page: page 3 at another page size shows other rows.
const PAGE_URL_PARAM = '_page'
const ROWS_PER_PAGE_URL_PARAM = '_limit'
const PAGE_IN_VIEW = new RegExp(`(^|[#&])(${PAGE_URL_PARAM}|${ROWS_PER_PAGE_URL_PARAM})=`)
// A link cannot ask the API for more rows than a page size a list offers.
const MAX_ROWS_PER_PAGE = 100
const END_FILTER_MARKER = '~'

const positiveInteger = (value: string | null, max = Number.MAX_SAFE_INTEGER): number | undefined => {
  if (isNull(value) || !/^\d+$/.test(value)) return undefined
  const number = Number(value)
  return number > 0 && number <= max ? number : undefined
}

// `URLSearchParams` percent-encodes characters a fragment accepts verbatim,
// and vue-router runs `encodeURI` over the hash, double-escaping `%`.
// So `_sort=id%2Cdesc` arrives as `id%252Cdesc` and the sort is lost.
// Decoding these keeps the hash stable through `router.push({ hash })`.
// `~` stays encoded because the end marker must never occur in a
// value. `&` and `=` carry the structure. `+` reads back as a space.
const RELAXED_IN_HASH: Record<string, string> = {
  '%2C': ',',
  '%3A': ':',
  '%2F': '/',
  '%40': '@',
  '%24': '$',
  '%21': '!',
  '%27': "'",
  '%28': '(',
  '%29': ')',
  '%3B': ';',
  '%3F': '?',
}
const relaxHashEncoding = (value: string) =>
  value.replace(/%(2C|3A|2F|40|24|21|27|28|29|3B|3F)/g, (match) => RELAXED_IN_HASH[match]!)

// `structuredClone` gives each array default a new identity, so `!==` is always true.
// Without a deep compare, an array default would be written into the URL on every submit.
const isSameFilterValue = (a: AllowedFilterValues, b: AllowedFilterValues): boolean => {
  if (isArray(a) && isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index])
  }
  return a === b
}

const isEmptyFilterValue = (value: AllowedFilterValues): boolean =>
  isUndefined(value) || isNull(value) || (isArray(value) && isEmptyArray(value)) || value === ''

// Whether a value has to be written: it differs from the default. A cleared field is written (as `name=`) only when
// its default is not empty, else a reload or a link would bring the default back.
const isStoredFilterValue = (value: AllowedFilterValues, defaultValue: AllowedFilterValues): boolean =>
  !isUndefined(value) &&
  !isSameFilterValue(value, defaultValue) &&
  !(isEmptyFilterValue(value) && isEmptyFilterValue(defaultValue))

/** Expects only the values to write, see `isStoredFilterValue`. */
const encodeFilterHash = (
  data: Record<string, AllowedFilterValues>,
  sortBy?: DatatableSortBy,
  page?: Pick<Pagination, 'page' | 'rowsPerPage'>,
  defaultRowsPerPage?: number
): string => {
  const params = new URLSearchParams()
  for (const key in data) {
    const value = data[key]
    if (isUndefined(value)) continue
    if (isEmptyFilterValue(value)) {
      params.set(key, '')
      continue
    }
    params.set(key, isArray(value) ? value.join(',') : String(value))
  }
  if (sortBy) {
    params.set(SORT_URL_PARAM, `${sortBy.key},${sortBy.order}`)
  }
  // Left out on the first page, so a list there keeps the address it had; a non-default page size goes in for F5.
  if (page && page.page > 1) {
    params.set(PAGE_URL_PARAM, String(page.page))
    params.set(ROWS_PER_PAGE_URL_PARAM, String(page.rowsPerPage))
  } else if (page && !isUndefined(defaultRowsPerPage) && page.rowsPerPage !== defaultRowsPerPage) {
    params.set(ROWS_PER_PAGE_URL_PARAM, String(page.rowsPerPage))
  }
  if (params.size === 0) return ''
  return relaxHashEncoding(params.toString()) + END_FILTER_MARKER
}

/**
 * Hash for a filter link, leaving out values equal to their default. Returns an empty string when nothing differs.
 * Pass `null` or `[]` to open the list with a field cleared whose default is not empty.
 * Use with `router.push({ name, hash })`. The hash needs the leading `#`, or vue-router appends it to the path.
 * A hash containing `%` (diacritics, `&`, `=`) does not survive the push. Check
 * `isRouterSafeHash` and fall back to setting `window.location.hash` after navigating.
 */
export function buildFilterHash<F extends readonly MakeFilterOption<string>[]>(
  filterConfig: FilterConfig<F>,
  filters: Partial<Record<keyof FilterData<F> & string, AllowedFilterValues>>,
  sortBy?: DatatableSortBy
): string {
  const data: Record<string, AllowedFilterValues> = {}
  for (const [key, value] of Object.entries(filters) as [string, AllowedFilterValues][]) {
    const field = filterConfig.fields[key as keyof FilterConfig<F>['fields']]
    if (isUndefined(field) || !isStoredFilterValue(value, field.default)) continue
    data[key] = value
  }
  const hash = encodeFilterHash(data, sortBy)
  return hash.length === 0 ? hash : '#' + hash
}

/** Whether `router.push({ hash })` would leave the hash intact — see `buildFilterHash`. */
export const isRouterSafeHash = (hash: string): boolean => !hash.includes('%')

const defaultRenderOptions: FilerRenderOptions = {
  skip: false,
  selected: true,
  selectedAtDefault: true,
  xs: undefined,
  sm: undefined,
  md: undefined,
  lg: undefined,
  xl: undefined,
}

export function createFilterStore<F extends readonly MakeFilterOption<string>[]>(filterFields: F): FilterData<F> {
  return reactive(
    filterFields.reduce((acc, field) => {
      return {
        ...acc,
        [field.name]: cloneDeep(field.default),
      }
    }, {} as FilterData<F>)
  ) as FilterData<F>
}

export function createFilter<F extends readonly MakeFilterOption<string>[]>(
  filterFields: F,
  store: FilterData<F>,
  options?: Partial<GeneralFilterOptions>
): {
  filterConfig: FilterConfig<F>
  filterData: FilterData<F>
} {
  const config = filterFields.reduce(
    (acc, filter) => {
      const key = filter.name as keyof FilterData<F>
      const defaultValue = cloneDeep(filter.default)

      return {
        ...acc,
        [key]: {
          name: key as string,
          variant: resolveValue(filter.variant, 'eq'),
          type: resolveValue(filter.type, 'custom'),
          titleT:
            filter.titleT ??
            (options?.system && options?.subject && filter.name
              ? `${options.system}.${options.subject}.filter.${filter.name}`
              : undefined),
          apiName: resolveValue(filter.apiName, filter.name),
          clearable: resolveValue(filter.clearable, true),
          mandatory: resolveValue(filter.mandatory, false),
          multiple: isArray(defaultValue),
          advanced: resolveValue(filter.advanced, false),
          related: resolveValue(filter.related, undefined),
          exclude: resolveValue(filter.exclude, false),
          persist: resolveValue(filter.persist, true),
          default: defaultValue,
          render: { ...defaultRenderOptions, ...resolveValue(filter.render, {}) },
        },
      }
    },
    {} as FilterConfig<F>['fields']
  )

  // A time interval names the field holding its upper bound.
  // The query builder and the chips read that config unchecked.
  // Fail here by name rather than with a TypeError on the first query.
  for (const field of Object.values(config) as FilterField[]) {
    if (field.related && !(field.related in config)) {
      throw new Error(`createFilter: "${field.name}" names related field "${field.related}", which is not configured`)
    }
  }

  const defaultGlobalOptions: GeneralFilterOptions = {
    elastic: false,
    system: undefined,
    subject: undefined,
    simpleFilters: false,
    ...options,
  }

  if (defaultGlobalOptions.elastic) {
    defaultGlobalOptions.simpleFilters = true
  }

  const filterConfig = reactive({
    general: defaultGlobalOptions,
    touched: false,
    fields: config,
  }) as FilterConfig<F>

  return {
    filterConfig,
    filterData: store as FilterData<F>,
  }
}

function resolveValue<T>(value: T | undefined, fallback: T): T {
  return isUndefined(value) ? fallback : value
}

export function useFilterClearHelpers<
  F extends readonly MakeFilterOption<string>[] = readonly MakeFilterOption<string>[],
>() {
  const clearOne = (name: keyof FilterData<F>, filterData: FilterData<F>, filterConfig: FilterConfig<F>) => {
    if (!filterConfig.fields[name]?.clearable) return
    filterData[name] = cloneDeep(filterConfig.fields[name].default)
  }

  const clearAll = (filterData: FilterData<F>, filterConfig: FilterConfig<F>) => {
    for (const filterName in filterConfig.fields) {
      clearOne(filterName as keyof FilterData<F>, filterData, filterConfig)
    }
  }
  const clearOneFilterSelected = (
    name: string,
    optionValue: number | string,
    filterData: FilterData<F>,
    filterConfig: FilterConfig<F>,
    filterSelected: Ref<Map<string, ValueObjectOption<string | number>[]>>
  ) => {
    if (!isClearable(name, filterConfig)) return
    const key = name as keyof FilterData<F>
    const config = filterConfig.fields[name as keyof FilterConfig<F>['fields']]
    const value = filterData[key]
    const write = (field: keyof FilterData<F>, newValue: AllowedFilterValues): boolean => {
      if (isSameFilterValue(filterData[field], newValue)) return false
      filterData[field] = newValue
      return true
    }
    let changed = false
    if (config.type === 'timeInterval' && config.related) {
      const from = write(key, config.default)
      const until = write(
        config.related as keyof FilterData<F>,
        filterConfig.fields[config.related as keyof FilterConfig<F>['fields']].default
      )
      changed = from || until
    } else if (isArray(value)) {
      const foundIndex = value.findIndex((item) => String(item) === String(optionValue))
      if (foundIndex !== -1) {
        const newArray = [...toRaw(value)]
        newArray.splice(foundIndex, 1)
        changed = write(key, newArray as AllowedFilterValues)
      }
    } else if (isString(value) || isNumber(value) || isBoolean(value)) {
      changed = write(key, config.default)
    }
    // The chip goes only with the value it names. A chip the data has no value for (the API's '007' for the
    // hash's 7) stays, and so does the data: dropping the chip alone would hide a value the query keeps.
    if (!changed) return
    const selectedFound = filterSelected.value.get(name)
    if (selectedFound && selectedFound.length === 1) {
      filterSelected.value.delete(name)
    } else if (selectedFound) {
      const chipIndex = selectedFound.findIndex((item) => item.value === optionValue)
      if (chipIndex !== -1) selectedFound.splice(chipIndex, 1)
    }
  }

  const clearAllFilterSelected = (
    filterData: FilterData<F>,
    filterConfig: FilterConfig<F>,
    filterSelected: Ref<Map<string, ValueObjectOption<string | number>[]>>
  ) => {
    for (const key of filterSelected.value.keys()) {
      if (isClearable(key, filterConfig)) {
        filterSelected.value.delete(key)
      }
    }
  }

  const isClearable = (name: string, filterConfig: FilterConfig<F>) => {
    const config = filterConfig.fields[name as keyof FilterConfig<F>['fields']]
    return !(config.mandatory || !config.clearable)
  }

  return {
    clearOne,
    clearAll,
    clearOneFilterSelected,
    clearAllFilterSelected,
    isClearable,
  }
}

/**
 * The sort a list had when it first restored its view, before the address or the storage changed it: the list's own
 * default, also one its setup put in after `usePagination`. Kept per pagination, so a pagination a module holds keeps
 * the default of its first visit, not a sort picked before the list was opened again.
 */
const listDefaultSort = new WeakMap<Ref<Pagination>, DatatableSortBy>()
// Its rows per page likewise; on the first page they are stored only when they differ.
const listDefaultRowsPerPage = new WeakMap<Ref<Pagination>, number>()

export interface FilterHelpersMoreOptions {
  storeFiltersLocalStorage: string | boolean // false to disable, string to override store key
  populateUrlParams: boolean
  // Keys the remembered page without turning on local storage. A select dialog sharing its subject with a list
  // sets its own, so searching or paging in it does not change the page Close returns that list to.
  pageStoreKey?: string
  // The keys the list may be sorted by. Another key in the address or the saved view is ignored and the list keeps
  // its default sort. Without it any key goes to the API.
  sortKeys?: readonly string[]
}

const FilterHelpersMoreOptionsDefault = {
  storeFiltersLocalStorage: true,
  populateUrlParams: true,
}

export function useFilterHelpers<F extends readonly MakeFilterOption<string>[] = readonly MakeFilterOption<string>[]>(
  filterData: FilterData<F>,
  filterConfig: FilterConfig<F>,
  moreOptions: Partial<FilterHelpersMoreOptions> = {}
) {
  const options = { ...FilterHelpersMoreOptionsDefault, ...moreOptions }

  let storeKey: undefined | string = undefined
  if (isString(options.storeFiltersLocalStorage)) {
    storeKey = options.storeFiltersLocalStorage
  } else if (
    isBoolean(options.storeFiltersLocalStorage) &&
    true === options.storeFiltersLocalStorage &&
    isString(filterConfig.general.system) &&
    isString(filterConfig.general.subject)
  ) {
    storeKey = 'tableFilter_' + filterConfig.general.system + '_' + filterConfig.general.subject
  }

  // The page key exists even when filters are not persisted.
  // A string override distinguishes tables sharing a subject.
  const pageStoreKey =
    options.pageStoreKey ??
    (isString(options.storeFiltersLocalStorage)
      ? options.storeFiltersLocalStorage
      : datatablePageKey(filterConfig.general.system, filterConfig.general.subject))
  // Provided so `ADatatablePagination` picks it up. Guarded because
  // the composable may run outside setup, where Vue would warn.
  if (getCurrentInstance()) {
    provide(DatatablePageStoreKey, pageStoreKey)
    provide(DatatablePageInViewKey, (pagination) => storePageInView(pagination))
  }
  // A filter link pasted into this list's tab changes only the hash. The list's own writes use `replaceState`, which
  // fires no `hashchange`. A fragment without the end marker and another path (Back to another list) are left alone.
  let reloadOnHashChange: (() => void) | undefined
  let listPath: string | undefined
  const onHashChange = () => {
    if (window.location.pathname !== listPath || isNull(parseLocationHash())) return
    filterConfig.touched = false
    reloadOnHashChange?.()
  }
  if (options.populateUrlParams !== false && getCurrentInstance()) {
    window.addEventListener('hashchange', onHashChange)
    onBeforeUnmount(() => window.removeEventListener('hashchange', onHashChange))
  }
  const { consumeStoredPage, getStoredRowsPerPage, getStoredView, setStoredPage } = useDatatablePageStore()
  // The filter and sort a page is shown in. Stored on load, submit and reset, which every change of them goes through.
  const viewOf = (sortBy: DatatableSortBy) => encodeFilterHash(getFilterDataForStoring(), sortBy)
  // `ADatatablePagination` stores the page only when its watcher sees a change. A list that opens on page 1,
  // or returns to it within the tick that restored another page, would keep the older page for the next Close.
  // The pagination of the list, the one load, submit and reset go through. A pager of another
  // pagination under the same provide (a dialog's) must not write this list's address.
  let listPagination: Ref<Pagination> | undefined
  const rememberShownPage = (pagination: Ref<Pagination>) => {
    listPagination = pagination
    setStoredPage(pageStoreKey, pagination.value.page, pagination.value.rowsPerPage, viewOf(pagination.value.sortBy))
  }
  // A page change goes into the address and local storage with the filter and sort,
  // so a reload, a link, Back or a return through the menu shows the same page.
  const storePageInView = (pagination: Ref<Pagination>) => {
    if (pagination !== listPagination) return
    const data = getFilterDataForStoring()
    const serialized = serializeFilters(data, pagination, true, true)
    // Page 1 at the default size is written only to take a stored page out, so a reset's emptied address stays empty.
    if (!PAGE_IN_VIEW.test(serialized) && !hasStoredPage()) return
    updateLocationHash(serialized)
    if (pageFitsStoredView(data)) storeFilterLocalStorage(serialized)
  }
  // The page Close kept. A list that keeps neither filter nor sort (no hash, no local storage) comes back with
  // both reset, and its page 3 would show other rows, so its page comes back only into the view it was shown in.
  // Not checked for other lists: they restore their view themselves, and many adjust the sort or a filter
  // in `getList` after a submit or reset stored the view, which would turn a correct restore into page 1.
  const keepsItsView = options.populateUrlParams || !isUndefined(storeKey)
  const consumeRestoredPage = (sortBy: DatatableSortBy) => {
    const page = consumeStoredPage(pageStoreKey)
    if (page === null || keepsItsView) return page
    const view = getStoredView(pageStoreKey)
    return view === null || view === viewOf(sortBy) ? page : null
  }
  // A restored page comes back at the page size it was shown at. At another size it would show other rows.
  const rowsPerPageFor = (pagination: Ref<Pagination>, restoredPage: number | null) =>
    restoredPage === null
      ? pagination.value.rowsPerPage
      : (getStoredRowsPerPage(pageStoreKey) ?? pagination.value.rowsPerPage)

  const { clearAll } = useFilterClearHelpers<F>()

  const getFilterDataForStoring = (): Record<string, AllowedFilterValues> => {
    const data: Record<string, AllowedFilterValues> = {}
    for (const filterName in filterData) {
      try {
        const key = filterName as keyof FilterData<F>
        const value = filterData[key]
        if (isStoredFilterValue(value, filterConfig.fields[key].default)) {
          data[filterName] = value
        }
      } catch (e) {
        // Ignore errors
      }
    }
    return data
  }

  // Fields whose value lives in the address only (`persist: false`). Local storage never holds them.
  const addressOnlyFields = (): string[] =>
    (Object.values(filterConfig.fields) as FilterField[])
      .filter((field) => field.persist === false)
      .map((field) => field.name)

  const withoutAddressOnly = (data: Record<string, AllowedFilterValues>): Record<string, AllowedFilterValues> => {
    const fields = addressOnlyFields()
    if (fields.length === 0) return data
    const kept = { ...data }
    for (const name of fields) delete kept[name]
    return kept
  }

  // A field kept in the address takes its value from the hash, else its default. The filter store may still hold
  // the value a link gave it on an earlier visit, and a list opened from the menu would silently show it.
  const resetAddressOnlyFields = (fromHash: Record<string, AllowedFilterValues> | undefined) => {
    for (const name of addressOnlyFields()) {
      if (fromHash && !isUndefined(fromHash[name])) continue
      const key = name as keyof FilterData<F>
      filterData[key] = cloneDeep(filterConfig.fields[key].default)
    }
  }

  const serializeFilters = (
    data: Record<string, AllowedFilterValues>,
    pagination: Ref<Pagination>,
    includeSort: boolean,
    includePage = false
  ): string => {
    return encodeFilterHash(
      data,
      includeSort ? pagination.value.sortBy : undefined,
      includePage ? pagination.value : undefined,
      listDefaultRowsPerPage.get(pagination)
    )
  }

  const deserializeFilters = (
    hash: string
  ): {
    filters: Record<string, AllowedFilterValues>
    sortBy: DatatableSortBy
    page?: number
    rowsPerPage?: number
  } | null => {
    if (!hash) return null
    if (hash.startsWith('#')) hash = hash.substring(1)

    // `URLSearchParams` encodes `~` in values, so the marker never occurs in our data.
    // A hash without it is foreign or truncated. `null` lets localStorage take over.
    const markerIndex = hash.indexOf(END_FILTER_MARKER)
    if (markerIndex === -1) return null
    hash = hash.slice(0, markerIndex)

    const params = new URLSearchParams(hash)
    const result: Record<string, AllowedFilterValues> = {}
    let sortBy: DatatableSortBy = null

    const sortParam = params.get(SORT_URL_PARAM)
    if (sortParam) {
      const [key, order] = sortParam.split(',')
      const known = isUndefined(options.sortKeys) || (!isUndefined(key) && options.sortKeys.includes(key))
      if (key && known && (order === SortOrder.Asc || order === SortOrder.Desc)) {
        sortBy = { key, order }
      }
      params.delete(SORT_URL_PARAM)
    }

    // `_limit` without `_page` is of the first page; an unusable `_page` drops `_limit` too.
    const pageParam = params.get(PAGE_URL_PARAM)
    const page = isNull(pageParam) ? 1 : positiveInteger(pageParam)
    const rowsPerPage = positiveInteger(params.get(ROWS_PER_PAGE_URL_PARAM), MAX_ROWS_PER_PAGE)
    params.delete(PAGE_URL_PARAM)
    params.delete(ROWS_PER_PAGE_URL_PARAM)

    for (const [key, value] of params.entries()) {
      const fieldConfig = filterConfig.fields[key as keyof typeof filterConfig.fields]
      if (isUndefined(fieldConfig)) {
        console.error(`Filter config not found for ${key}`)
        continue
      }
      const isMultiple = fieldConfig.multiple ?? false

      // A cleared field, see `isStoredFilterValue`. A mandatory one has no cleared state.
      if (value === '') {
        if (!fieldConfig.mandatory) result[key] = isMultiple ? [] : null
        continue
      }

      if (isMultiple) {
        const items = value.split(',')

        const allNumeric = items.every((item) => item !== '' && String(Number(item)) === item)

        result[key] = allNumeric ? items.map(Number) : items
      } else {
        result[key] = value
      }
    }

    // A page without its rows per page is left out: it would show other rows at the list's page size.
    const hasPage = !isUndefined(page) && !isUndefined(rowsPerPage)

    // An empty result would still count as "found", shadowing localStorage.
    if (isEmptyObject(result) && isNull(sortBy) && !hasPage) return null

    return hasPage ? { filters: result, sortBy, page, rowsPerPage } : { filters: result, sortBy }
  }

  // A submit replaces the history entry instead of adding one.
  // `replaceState` fires no popstate, so vue-router runs no navigation or guards per submit.
  // Its `current` is patched so the router's next push, which rewrites this entry, keeps the hash.
  const replaceHash = (hash: string) => {
    const url = window.location.pathname + window.location.search + hash
    const state = window.history.state
    const patched =
      isObject(state) && isString((state as { current?: unknown }).current)
        ? { ...state, current: ((state as { current: string }).current.split('#')[0] ?? '') + hash }
        : state
    window.history.replaceState(patched, '', url)
  }

  const updateLocationHash = (serialized: string) => {
    if (options.populateUrlParams === false) return
    replaceHash('#' + serialized)
  }

  const resetLocationHash = () => {
    if (options.populateUrlParams === false) return
    replaceHash('')
  }

  const parseLocationHash = () => {
    if (options.populateUrlParams === false) return null
    return deserializeFilters(window.location.hash)
  }

  const storeFilterLocalStorage = (serialized: string) => {
    if (!storeKey || !localStorage) return
    localStorage.setItem(storeKey, serialized)
  }

  // The saved view without the fields kept in the address, also when it was saved before they were.
  const readStoredView = (): string | null => {
    if (!storeKey || !localStorage) return null
    const stored = localStorage.getItem(storeKey)
    if (!stored || !isString(stored)) return null
    const fields = addressOnlyFields()
    const markerIndex = stored.indexOf(END_FILTER_MARKER)
    if (fields.length === 0 || markerIndex === -1) return stored
    const params = new URLSearchParams(stored.slice(0, markerIndex))
    if (!fields.some((name) => params.has(name))) return stored
    for (const name of fields) params.delete(name)
    return params.size === 0 ? '' : relaxHashEncoding(params.toString()) + END_FILTER_MARKER
  }

  const loadFilterLocalStorage = () => {
    const stored = readStoredView()
    if (!stored) return null
    return deserializeFilters(stored)
  }

  const hasStoredPage = () =>
    (options.populateUrlParams !== false && PAGE_IN_VIEW.test(window.location.hash)) ||
    (!isUndefined(storeKey) && !!localStorage && PAGE_IN_VIEW.test(localStorage.getItem(storeKey) ?? ''))

  const hasAddressOnlyValue = (data: Record<string, AllowedFilterValues>) =>
    addressOnlyFields().some((name) => !isUndefined(data[name]))

  // The filter fields of a serialized view, without its sort and page, in one order.
  const filterFieldsOf = (serialized: string): string => {
    const markerIndex = serialized.indexOf(END_FILTER_MARKER)
    const params = new URLSearchParams(markerIndex === -1 ? serialized : serialized.slice(0, markerIndex))
    params.delete(SORT_URL_PARAM)
    params.delete(PAGE_URL_PARAM)
    params.delete(ROWS_PER_PAGE_URL_PARAM)
    params.sort()
    return params.toString()
  }

  // Local storage takes a page only with the view it restores. A view it cannot restore (a field kept in the address)
  // or another view than the one it holds (a link naming a page but no field) leaves it as it is: the menu would
  // open the saved view, or the whole list, on the page of another one. The sort is not compared, as lists switch it
  // in `getList` after a submit (a text search sorted by score), and their page would never be kept.
  const pageFitsStoredView = (data: Record<string, AllowedFilterValues>): boolean => {
    if (hasAddressOnlyValue(data)) return false
    const stored = readStoredView()
    if (!stored || !stored.includes(END_FILTER_MARKER)) return true
    return filterFieldsOf(stored) === filterFieldsOf(encodeFilterHash(data))
  }

  // A list that keeps its view goes back to its default sort and page size too, as a reload of the emptied address
  // and storage opens the defaults (#87746).
  const resetFilter = (pagination: Ref<Pagination>, callback?: AnyFn) => {
    const sortBy =
      keepsItsView && listDefaultSort.has(pagination)
        ? cloneDeep(listDefaultSort.get(pagination) as DatatableSortBy)
        : pagination.value.sortBy
    const defaultRowsPerPage = listDefaultRowsPerPage.get(pagination)
    const rowsPerPage =
      keepsItsView && !isUndefined(defaultRowsPerPage) ? defaultRowsPerPage : pagination.value.rowsPerPage
    pagination.value = { ...pagination.value, sortBy, rowsPerPage, page: 1 }
    rememberShownPage(pagination)
    if (storeKey && localStorage) {
      localStorage.removeItem(storeKey)
    }
    resetLocationHash()
    filterConfig.touched = false
    if (callback) callback()
  }

  const submitFilter = (pagination: Ref<Pagination>, callback?: AnyFn) => {
    const data = getFilterDataForStoring()
    pagination.value = { ...pagination.value, page: 1 }
    updateLocationHash(serializeFilters(data, pagination, true, true))
    storeFilterLocalStorage(serializeFilters(withoutAddressOnly(data), pagination, true, true))
    rememberShownPage(pagination)
    filterConfig.touched = false
    if (callback) callback()
  }

  const loadStoredFilters = (pagination: Ref<Pagination>, callback?: AnyFn) => {
    reloadOnHashChange = () => loadStoredFilters(pagination, callback)
    listPath = window.location.pathname
    if (!listDefaultSort.has(pagination)) listDefaultSort.set(pagination, cloneDeep(pagination.value.sortBy))
    if (!listDefaultRowsPerPage.has(pagination)) listDefaultRowsPerPage.set(pagination, pagination.value.rowsPerPage)
    let source: 'hash' | 'localStorage' = 'hash'
    let storedFromHash = parseLocationHash()
    if (isNull(storedFromHash)) {
      source = 'localStorage'
      storedFromHash = loadFilterLocalStorage()
    }
    resetAddressOnlyFields(source === 'hash' && storedFromHash ? storedFromHash.filters : undefined)
    if (
      isNull(storedFromHash) ||
      (isEmptyObject(storedFromHash.filters) && isNull(storedFromHash.sortBy) && isUndefined(storedFromHash.page))
    ) {
      const restoredPage = consumeRestoredPage(pagination.value.sortBy)
      if (restoredPage !== null) {
        pagination.value = {
          ...pagination.value,
          page: restoredPage,
          rowsPerPage: rowsPerPageFor(pagination, restoredPage),
        }
      }
      rememberShownPage(pagination)
      if (callback) callback()
      return false
    }

    // A hash naming at least one field describes the whole view, whether
    // from a link or from going back. Reset the fields it omits.
    // Otherwise they keep values from the module-level store, and the same link lands
    // differently. Local storage still merges, since it omits fields equal to their default.
    // A `_sort`-only hash is excluded. It can come from a link for
    // another table on the same page and must not wipe this filter.
    // Only `clearable` fields are reset.
    const hashDescribesThisView = source === 'hash' && !isEmptyObject(storedFromHash.filters)
    if (hashDescribesThisView) {
      clearAll(filterData, filterConfig)
    }

    for (const filterName in filterData) {
      const key = filterName as keyof FilterData<F>
      let value = storedFromHash.filters[key]
      if (isUndefined(value)) continue
      if (isString(value)) {
        const tryConvertNumber = stringToNumber(value)
        if (!isNull(tryConvertNumber) && String(tryConvertNumber) === value) {
          value = tryConvertNumber
        } else {
          const tryConvertBoolean = stringToBooleanExact(value)
          if (!isNull(tryConvertBoolean)) {
            value = tryConvertBoolean
          }
        }
      }
      filterData[key] = value
    }
    if (source === 'localStorage') {
      const stored = readStoredView()
      if (stored) {
        updateLocationHash(stored)
      }
    }
    // A link may omit the sort. Taking `null` would drop `order[...]` from
    // the query, and paging without ORDER BY can repeat or skip rows.
    const sortBy = storedFromHash.sortBy ?? pagination.value.sortBy
    // Always consumed. The flag means "the next list should restore
    // its page". Leaving it set would pass the page to the next table.
    const restoredPage = consumeRestoredPage(sortBy)
    const storedPage = restoredPage === null ? storedFromHash.page : undefined
    pagination.value = {
      ...pagination.value,
      sortBy,
      // A link starts at the page it names, else the first. A restored page still wins.
      // Only the close button sets that flag, meaning the user returns
      // to this list, and that address carries the list's own hash.
      page: restoredPage ?? storedPage ?? (source === 'hash' ? 1 : pagination.value.page),
      rowsPerPage: isUndefined(storedPage)
        ? rowsPerPageFor(pagination, restoredPage)
        : (storedFromHash.rowsPerPage ?? pagination.value.rowsPerPage),
    }
    rememberShownPage(pagination)
    if (hashDescribesThisView) {
      // Local storage mirrors the last applied state, so a link becomes the view the user returns to.
      // Re-serialized to drop values equal to their default. A sort-only hash does not overwrite it.
      // Without the page when a field kept in the address is left out: the page is of the view with that field.
      const data = getFilterDataForStoring()
      storeFilterLocalStorage(serializeFilters(withoutAddressOnly(data), pagination, true, !hasAddressOnlyValue(data)))
    }
    if (callback) callback()
    return true
  }

  return {
    loadStoredFilters,
    resetFilter,
    submitFilter,
    serializeFilters,
    deserializeFilters,
  }
}

/**
 * Provides the filter (`FilterConfigKey`, `FilterDataKey`) and `pagination` (`DatatablePaginationKey`)
 * to the filter bar and `ADatatablePagination` below, and wires the list to them.
 * `getList` is a debounced `fetchList(pagination, filterData, filterConfig)` that resolves when
 * the load finishes. A call superseded within the debounce resolves at once without loading.
 * Submit, reset and sort go through `useFilterHelpers` (with `filterHelpersOptions`).
 * On mount the stored filter and remembered page are restored before the first load.
 * Use only for a datatable that is the parent of its filter bar. Wire it by hand when the first load skips the stored
 * filter, `getList` adds logic, sort is custom, `fetchList` takes other arguments, or a parent renders the filter bar.
 * @example
 * const { filterData, filterConfig } = useFaqListFilter()
 * const { fetchList, listItems } = useFaqListActions()
 * const { pagination } = usePagination(SORT_BY_ID)
 * const { getList, sortByChange, submitFilterAction, resetFilterAction
 * } = useDatatableList(filterData, filterConfig, pagination, fetchList)
 */
export function useDatatableList<
  F extends readonly MakeFilterOption<string>[] = readonly MakeFilterOption<string>[],
  R = unknown,
>(
  filterData: FilterData<F>,
  filterConfig: FilterConfig<F>,
  pagination: Ref<Pagination>,
  fetchList: (pagination: Ref<Pagination>, filterData: FilterData<F>, filterConfig: FilterConfig<F>) => R,
  filterHelpersOptions: Partial<FilterHelpersMoreOptions> = {}
) {
  provide(FilterConfigKey, filterConfig as FilterConfig)
  provide(FilterDataKey, filterData as FilterData)
  provide(DatatablePaginationKey, pagination)
  const { resetFilter, submitFilter, loadStoredFilters } = useFilterHelpers(
    filterData,
    filterConfig,
    filterHelpersOptions
  )
  const getList = useDebounceFn(() => fetchList(pagination, filterData, filterConfig))
  const submitFilterAction = () => submitFilter(pagination, getList)
  const resetFilterAction = () => resetFilter(pagination, getList)
  onMounted(() => loadStoredFilters(pagination, getList))
  return { getList, sortByChange: submitFilterAction, submitFilterAction, resetFilterAction }
}

export type AllowedFilterValues = number | number[] | string | string[] | null | undefined | boolean

export interface GeneralFilterOptions {
  system?: string
  subject?: string
  elastic?: boolean
  simpleFilters?: boolean
}

export interface FilerRenderOptions {
  skip: boolean
  // Whether the field shows as a chip in `FiltersSelected`. Default true.
  // Optional because other admins may construct `FilerRenderOptions`.
  selected?: boolean
  // Whether the chip shows while the field holds its default. Default true. `false` suits a default every search
  // applies (DAM's `visible: true`), so the chips show only what the user changed.
  selectedAtDefault?: boolean
  xs: number | undefined
  sm: number | undefined
  md: number | undefined
  lg: number | undefined
  xl: number | undefined
}

export type FilterVariant =
  | 'search'
  | 'lt'
  | 'in'
  | 'notIn'
  | 'endsWith'
  | 'startsWith'
  | 'contains'
  | 'memberOf'
  | 'neq'
  | 'gte'
  | 'gt'
  | 'eq'
  | 'lte'
  | 'custom'

export type FilterType = 'boolean' | 'datetime' | 'integer' | 'string' | 'custom' | 'timeInterval'

export interface MakeFilterOption<TName extends string = string> {
  name: TName
  default: AllowedFilterValues
  type?: FilterType
  variant?: FilterVariant
  titleT?: string
  apiName?: string
  clearable?: boolean
  mandatory?: boolean
  advanced?: boolean
  exclude?: boolean
  /**
   * `false` keeps the field's value in the address only, for a field a link sets (a hidden id of a group, of a
   * record): it applies from the URL hash and goes into the hash and the API query as any other, but is never written
   * to local storage (`storeFiltersLocalStorage`) and never read back from it, also from a value saved before. A list
   * loaded without it in the hash shows it at its default, also when the filter store still holds it from an earlier
   * visit. A bookmark keeps it, as the user saves it on purpose. Default `true`.
   */
  persist?: boolean
  related?: string | undefined
  render?: Partial<FilerRenderOptions>
}

export interface FilterField {
  name: string
  type: FilterType
  variant: FilterVariant
  titleT?: string
  default: AllowedFilterValues
  apiName: string
  clearable: boolean
  mandatory: boolean
  multiple: boolean
  advanced: boolean
  exclude: boolean
  /** See `MakeFilterOption.persist`. Optional for a field built by hand; missing reads as `true`. */
  persist?: boolean
  related: string | undefined
  render: FilerRenderOptions
}

export type FilterConfig<F extends readonly MakeFilterOption<string>[] = readonly MakeFilterOption<string>[]> = {
  general: GeneralFilterOptions
  touched: boolean
  fields: {
    [P in F[number]['name']]: FilterField
  }
}

export type FilterData<F extends readonly MakeFilterOption<string>[] = readonly MakeFilterOption<string>[]> = {
  [P in F[number]['name']]: AllowedFilterValues
}
