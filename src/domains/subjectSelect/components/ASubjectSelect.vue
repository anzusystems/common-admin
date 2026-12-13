<script lang="ts" setup generic="TItem">
import { computed, nextTick, onMounted, provide, ref, toRaw, watch, withModifiers } from 'vue'
import { isNull, isObject, isUndefined } from '@/shared/utils/common'
import ADialogToolbar from '@/domains/ui/components/ADialogToolbar.vue'
import { useI18n } from 'vue-i18n'
import { useDisplay } from 'vuetify'
import type { Pagination } from '@/domains/api/composables/pagination'
import ADatatablePagination from '@/domains/filters/datatable/components/ADatatablePagination.vue'
import { SubjectSelectCloseSidebarKey } from '@/domains/filters/utils/filterInjectionKeys'

const props = withDefaults(
  defineProps<{
    selectedItems: Array<TItem>
    pagination: Pagination
    loading?: boolean
    minCount?: number
    maxCount?: number
    modelValue?: boolean | undefined // dialog
    dialogTitleT?: string
    paginationMode?: 'standard' | 'more'
    autoOpen?: boolean
  }>(),
  {
    loading: false,
    minCount: 1,
    maxCount: 1,
    modelValue: undefined,
    dialogTitleT: 'common.subjectSelect.texts.title',
    paginationMode: 'standard',
    autoOpen: false,
  }
)
const emit = defineEmits<{
  (e: 'update:modelValue', data: boolean): void
  (e: 'update:pagination', data: Pagination): void
  (e: 'open'): void
  (e: 'pageChange'): void
  (e: 'confirm', data: Array<TItem>): void
  (e: 'fetchNextPage'): void
}>()

const dialogLocal = ref(false)
const dialog = computed({
  get() {
    if (isUndefined(props.modelValue)) return dialogLocal.value
    return props.modelValue
  },
  set(newValue: boolean) {
    dialogLocal.value = newValue
    emit('update:modelValue', newValue)
  },
})

const paginationComputed = computed({
  get: () => props.pagination,
  set: (newValue) => {
    emit('update:pagination', { ...toRaw(newValue) })
  },
})

const { mdAndDown } = useDisplay()
const sidebarLeft = ref(!mdAndDown.value)

const closeSidebarOnMobile = () => {
  if (mdAndDown.value) sidebarLeft.value = false
}

provide(SubjectSelectCloseSidebarKey, closeSidebarOnMobile)

const { t } = useI18n()

const selectedItemsCount = computed(() => {
  return props.selectedItems.length
})

const disabledSubmit = computed(() => {
  return selectedItemsCount.value < props.minCount || selectedItemsCount.value > props.maxCount
})

const onOpen = () => {
  emit('open')
  sidebarLeft.value = !mdAndDown.value
  dialog.value = true
}

const toggleSidebar = () => {
  sidebarLeft.value = !sidebarLeft.value
}

const onClose = () => {
  dialog.value = false
}

const onConfirm = () => {
  emit(
    'confirm',
    props.selectedItems.map((item) => toRaw(item))
  )
  onClose()
}
// The pick as the host sets it on open, once its open handler has run. The host keeps a pick only on confirm and sets
// it anew on the next open, so a stray Esc loses only what changed since (#88055).
// Items compare by their id: a table holds the object of its row in place of an equal preselected one.
const pickKeys = () =>
  props.selectedItems.map((item) => {
    const raw = toRaw(item)
    return isObject(raw) && 'id' in raw ? raw.id : raw
  })
let pickOnOpen: unknown[] = []
watch(
  dialog,
  async (open) => {
    if (!open) return
    await nextTick()
    pickOnOpen = pickKeys()
  },
  { immediate: true }
)
const onEscape = () => {
  const pick = pickKeys()
  if (pick.length !== pickOnOpen.length || pick.some((key) => !pickOnOpen.includes(key))) return
  onClose()
}

const fetchNextPage = () => {
  emit('fetchNextPage')
}

const onPageChange = () => {
  emit('pageChange')
}

const lastPage = computed(() => {
  return Math.ceil(paginationComputed.value.totalCount / paginationComputed.value.rowsPerPage)
})

// `>=`, not `===`. An empty list has `lastPage` 0 while `page` is at least 1, so they never meet.
// The same holds before the first request.
const hasNextPage = computed(() => {
  return !(
    (isNull(paginationComputed.value.hasNextPage) && paginationComputed.value.page >= lastPage.value) ||
    paginationComputed.value.hasNextPage === false
  )
})

const autoloadOnIntersect = (isIntersecting: boolean) => {
  if (isIntersecting && hasNextPage.value && !props.loading) {
    fetchNextPage()
  }
}

onMounted(() => {
  if (props.autoOpen) {
    onOpen()
  }
})

defineExpose({
  open: onOpen,
  closeSidebarOnMobile,
})
</script>

<template>
  <slot
    name="activator"
    :props="{ onClick: withModifiers(() => onOpen(), ['stop']) }"
  />
  <VDialog
    v-bind="$attrs"
    :model-value="dialog"
    fullscreen
    class="subject-select"
    @update:model-value="emit('update:modelValue', $event)"
    @keydown.esc="onEscape"
  >
    <VCard
      v-if="dialog"
      class="subject-select__card"
    >
      <ADialogToolbar
        class="subject-select__toolbar border-b"
        @cancel="onClose"
      >
        <slot name="title">
          {{ t(dialogTitleT) }}
        </slot>
      </ADialogToolbar>
      <VToolbar
        density="compact"
        color="transparent"
        :height="46"
        elevation="0"
        class="border-b subject-select__second-bar"
      >
        <slot name="second-bar">
          <div class="d-flex flex-column w-100 px-1 align-center">
            <div class="d-flex justify-space-between w-100 align-center">
              <div class="d-flex align-center">
                <VBtn
                  :aria-label="t('common.subjectSelect.filter.toggle')"
                  icon
                  :width="30"
                  :height="30"
                  @click="toggleSidebar"
                >
                  <VIcon
                    icon="mdi-tune"
                    :size="16"
                  />
                  <VTooltip
                    activator="parent"
                    location="bottom"
                  >
                    {{ t('common.subjectSelect.filter.toggle') }}
                  </VTooltip>
                </VBtn>
                <slot name="second-bar-left" />
              </div>
              <div class="d-flex align-center">
                <slot name="second-bar-right" />
              </div>
            </div>
          </div>
        </slot>
      </VToolbar>
      <div
        class="subject-select__main"
        :class="{ 'subject-select__main--sidebar-active': sidebarLeft }"
      >
        <div class="subject-select__sidebar border-e">
          <div class="subject-select-filter">
            <slot name="filter" />
          </div>
        </div>
        <div class="subject-select__content">
          <slot name="content" />
          <div
            v-if="paginationMode === 'more'"
            class="d-flex w-100 align-center justify-center pa-4"
          >
            <ABtnSecondary
              v-show="hasNextPage || loading"
              v-intersect.quiet="autoloadOnIntersect"
              :loading="loading"
              size="small"
              @click="fetchNextPage"
            >
              <slot name="button-confirm-title">
                {{ t('common.button.loadMore') }}
              </slot>
            </ABtnSecondary>
          </div>
          <ADatatablePagination
            v-else
            v-model="paginationComputed"
            @change="onPageChange"
          />
        </div>
      </div>
      <div class="subject-select__actions border-t">
        <div v-if="minCount === maxCount">
          {{
            t('common.subjectSelect.texts.pickExactCount', {
              count: minCount,
              selected: selectedItemsCount,
            })
          }}
        </div>
        <div v-else>
          {{
            t('common.subjectSelect.texts.pickRangeCount', {
              minCount: minCount,
              maxCount: maxCount,
              selected: selectedItemsCount,
            })
          }}
        </div>
        <VSpacer />
        <ABtnPrimary
          :disabled="disabledSubmit"
          @click.stop="onConfirm"
        >
          <slot name="button-confirm-title">
            {{ t('common.button.confirm') }}
          </slot>
        </ABtnPrimary>
      </div>
    </VCard>
  </VDialog>
</template>
