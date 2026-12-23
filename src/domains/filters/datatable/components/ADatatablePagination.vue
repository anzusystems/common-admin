<script lang="ts" setup>
import { computed, inject, watch } from 'vue'
import { isNull, isUndefined } from '@/shared/utils/common'
import { useI18n } from 'vue-i18n'
import {
  DatatablePageInViewKey,
  DatatablePageStoreKey,
  DatatablePaginationKey,
  FilterConfigKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import { useThrottleFn } from '@vueuse/core'
import { datatablePageKey, useDatatablePageStore } from '@/domains/system/store/datatablePageStore'

withDefaults(
  defineProps<{
    itemsPerPageOptions?: number[]
    hideRecordsPerPage?: boolean
  }>(),
  {
    itemsPerPageOptions: () => [10, 25, 50],
    hideRecordsPerPage: false,
  }
)
const emit = defineEmits<{
  (e: 'change'): void
}>()

const pagination = inject(DatatablePaginationKey)

if (isUndefined(pagination)) {
  throw new Error('Incorrect provide/inject config.')
}

const { t } = useI18n()
const { setStoredPage } = useDatatablePageStore()

// `useFilterHelpers` provides the key, so tables sharing a system/subject stay apart.
// Both are optional. A datatable providing pagination without them uses the shared bucket.
const providedPageKey = inject(DatatablePageStoreKey, undefined)
const storePageInView = inject(DatatablePageInViewKey, undefined)
const filterConfig = inject(FilterConfigKey, undefined)
const pageStoreKey = computed(
  () => providedPageKey ?? datatablePageKey(filterConfig?.general.system, filterConfig?.general.subject)
)

const lastPage = computed(() => {
  return Math.ceil(pagination.value.totalCount / pagination.value.rowsPerPage)
})

// A page without records (an empty list, or a page past its end) shows 0 - 0, not a range that starts after it ends.
const displayedFrom = computed(() => {
  if (pagination.value.currentViewCount === 0) return 0
  return pagination.value.page * pagination.value.rowsPerPage - pagination.value.rowsPerPage + 1
})

const displayedTo = computed(() => {
  if (pagination.value.currentViewCount === 0) return 0
  return (
    pagination.value.page * pagination.value.rowsPerPage -
    pagination.value.rowsPerPage +
    pagination.value.currentViewCount
  )
})

const disabledFirstAndPrev = computed(() => {
  return pagination.value.page === 1
})

// `>=`, not `===`. An empty list has `lastPage` 0 while `page` is at least 1, so they never meet.
// The same holds before the first request.
const disabledLast = computed(() => {
  return !isNull(pagination.value.hasNextPage) || pagination.value.page >= lastPage.value
})

const disabledNext = computed(() => {
  return (
    (isNull(pagination.value.hasNextPage) && pagination.value.page >= lastPage.value) ||
    pagination.value.hasNextPage === false
  )
})

// `undefined` when unknown: without a total count, a page past the end does not say how many records there are.
const computedTotalCountText = computed(() => {
  if (!isNull(pagination.value.hasNextPage)) {
    if (pagination.value.currentViewCount === 0 && pagination.value.page > 1) return undefined
    return pagination.value.hasNextPage ? displayedTo.value + 1 + '+' : displayedTo.value
  }
  return pagination.value.totalCount
})

// One watcher for both. A restore after Close sets the page and the rows per page together, and a separate
// rows watcher put that page back to 1. Rows per page changed alone (the toggle) still start on page 1.
watch(
  [() => pagination.value.page, () => pagination.value.rowsPerPage],
  ([page, rowsPerPage], [oldPage, oldRowsPerPage]) => {
    if (rowsPerPage !== oldRowsPerPage && page === oldPage && page !== 1) {
      // Runs this watcher again for the page, which stores it and emits once.
      pagination.value.page = 1
      return
    }
    setStoredPage(pageStoreKey.value, page, rowsPerPage)
    storePageInView?.(pagination)
    emit('change')
  }
)

// Leading edge only. The throttle guards against click spam.
// VueUse 15 defaults `trailing` to true, which replays the last click and can step
// past `lastPage`, because the queued callback does not recheck the disabled state.
const onClickFirst = useThrottleFn(
  () => {
    pagination.value.page = 1
  },
  300,
  false
)

const onClickLast = useThrottleFn(
  () => {
    pagination.value.page = lastPage.value
  },
  300,
  false
)

const onClickPrev = useThrottleFn(
  () => {
    pagination.value.page = pagination.value.page - 1
  },
  300,
  false
)

const onClickNext = useThrottleFn(
  () => {
    pagination.value.page = pagination.value.page + 1
  },
  300,
  false
)
</script>

<template>
  <div class="anzu-data-footer">
    <div
      v-if="!hideRecordsPerPage"
      class="anzu-data-footer__page-limit"
    >
      {{ t('common.system.datatable.itemsPerPage') }}:
      <VBtnToggle
        v-model="pagination.rowsPerPage"
        class="ml-2"
        density="compact"
        mandatory
        data-cy="table-size"
      >
        <VBtn
          v-for="item in itemsPerPageOptions"
          :key="item"
          :color="item === pagination.rowsPerPage ? 'secondary' : ''"
          :value="item"
          density="compact"
          size="small"
          variant="text"
        >
          {{ item }}
        </VBtn>
      </VBtnToggle>
    </div>
    <div class="anzu-data-footer__pagination">
      {{ displayedFrom }} - {{ displayedTo }}
      <template v-if="!isUndefined(computedTotalCountText)">
        {{ t('common.system.datatable.from') }} {{ computedTotalCountText }}
      </template>
    </div>
    <div class="anzu-data-footer__icons-before">
      <VBtn
        :disabled="disabledFirstAndPrev"
        icon="mdi-page-first"
        :aria-label="t('$vuetify.pagination.ariaLabel.first')"
        size="small"
        variant="text"
        @click.stop="onClickFirst"
      />
      <VBtn
        :disabled="disabledFirstAndPrev"
        icon="mdi-chevron-left"
        :aria-label="t('$vuetify.pagination.ariaLabel.previous')"
        size="small"
        variant="text"
        @click.stop="onClickPrev"
      />
    </div>
    <div class="current-page">
      <span>{{ pagination.page }}</span>
    </div>
    <div class="anzu-data-footer__icons-after">
      <VBtn
        :disabled="disabledNext"
        icon="mdi-chevron-right"
        :aria-label="t('$vuetify.pagination.ariaLabel.next')"
        size="small"
        variant="text"
        @click.stop="onClickNext"
      />
      <VBtn
        :disabled="disabledLast"
        icon="mdi-page-last"
        :aria-label="t('$vuetify.pagination.ariaLabel.last')"
        size="small"
        variant="text"
        @click.stop="onClickLast"
      />
    </div>
  </div>
</template>

<style lang="scss">
.anzu-data-footer {
  margin-top: 10px;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  font-size: 0.75rem;
  padding: 0 8px;

  > div.current-page {
    padding-left: 10px;
    padding-right: 10px;
    user-select: none;
    min-width: 40px;
    display: flex;
    text-align: center;
    align-items: center;
    justify-content: center;
  }

  &__page-limit {
    display: flex;
    align-items: center;
    flex: 0 0 0;
    justify-content: flex-end;
    white-space: nowrap;
    margin-right: 14px;
  }

  &__pagination {
    display: block;
    text-align: center;
    margin: 0 32px 0 24px;
  }
}
</style>
