<script lang="ts" setup>
import { computed, inject, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isArray, isNumber, isString, isUndefined } from '@/shared/utils/common'
import { useFilterClearHelpers } from '@/domains/filters/composables/filterFactory'
import {
  FilterConfigKey,
  FilterDataKey,
  FilterSelectedKey,
  FilterSubmitResetCounterKey,
} from '@/domains/filters/utils/filterInjectionKeys'

const props = withDefaults(
  defineProps<{
    name: string
    placeholder?: string | undefined
    /** Shown under the field for as long as it is given, e.g. while the value changes what the other filters do. */
    hint?: string | undefined
    dataCy?: string
  }>(),
  {
    placeholder: undefined,
    hint: undefined,
    dataCy: 'filter-string',
  }
)
const emit = defineEmits<{
  (e: 'change'): void
}>()

const submitResetCounter = inject(FilterSubmitResetCounterKey)
const filterSelected = inject(FilterSelectedKey)
const filterConfig = inject(FilterConfigKey)
const filterData = inject(FilterDataKey)

if (
  isUndefined(submitResetCounter) ||
  isUndefined(filterSelected) ||
  isUndefined(filterConfig) ||
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterConfig.fields[props.name]) ||
  isUndefined(filterData) ||
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterData[props.name])
) {
  throw new Error('Incorrect provide/inject config.')
}

const modelValue = computed({
  get() {
    return filterData[props.name]
  },
  set(newValue) {
    filterData[props.name] = newValue
    filterConfig.touched = true
    emit('change')
  },
})

// The setup above throws unless the field is configured.
const filterConfigCurrent = computed(() => filterConfig.fields[props.name]!)

const { t } = useI18n()

const label = computed(() => {
  return filterConfigCurrent.value.titleT ? t(filterConfigCurrent.value.titleT) : undefined
})

const placeholderComputed = computed(() => {
  if (!isUndefined(props.placeholder)) return props.placeholder
  if (filterConfigCurrent.value.variant === 'startsWith') return t('common.model.filterPlaceholder.startsWith')
  if (filterConfigCurrent.value.variant === 'eq') return t('common.model.filterPlaceholder.eq')
  if (filterConfigCurrent.value.variant === 'search' || filterConfigCurrent.value.variant === 'contains')
    return t('common.model.filterPlaceholder.contains')
  return ''
})

const { clearOne } = useFilterClearHelpers()

const clearField = () => {
  clearOne(props.name, filterData, filterConfig)
  updateSelected()
}

const updateSelected = () => {
  // A field with an array default (`variant: 'in'`) comes back from a hash or a bookmark as an array, of one value too.
  const values: unknown[] = isArray(modelValue.value) ? modelValue.value : [modelValue.value]
  const items = values.filter((item) => isNumber(item) || (isString(item) && item.length > 0)) as (string | number)[]
  // `null` arrives when the filter is reset from outside. Loading a hash clears every field first.
  // The chip must be removed too, or it names a value the query no longer has.
  if (items.length === 0) {
    filterSelected.value.delete(props.name)
    return
  }
  filterSelected.value.set(
    props.name,
    items.map((item) => ({ title: String(item), value: item }))
  )
}

watch(
  () => filterData[props.name],
  (newValue, oldValue) => {
    if (newValue === oldValue) return
    updateSelected()
  },
  { immediate: true }
)
// A reset or a bookmark drops the chips, and a value it leaves unchanged runs no watcher.
watch(submitResetCounter, updateSelected)
</script>

<template>
  <VTextField
    v-model="modelValue"
    :label="label"
    :placeholder="placeholderComputed"
    :clearable="!filterConfigCurrent.mandatory"
    :data-cy="dataCy"
    :hint="hint"
    :persistent-hint="!!hint"
    :hide-details="!hint"
    autocomplete="off"
    @blur="updateSelected"
    @click:clear.stop="clearField"
  />
</template>
