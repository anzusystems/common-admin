<script lang="ts" setup>
import type { ValueObjectOption } from '@/shared/types/ValueObject'
import { computed, inject, watch, getCurrentInstance } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  FilterConfigKey,
  FilterDataKey,
  FilterSelectedKey,
  FilterSubmitResetCounterKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import { isArray, isBoolean, isNull, isUndefined } from '@/shared/utils/common'
import { type AllowedFilterValues, useFilterClearHelpers } from '@/domains/filters/composables/filterFactory'

const props = withDefaults(
  defineProps<{
    name: string
    items: ValueObjectOption<string | number | boolean>[]
    dataCy?: string
    variant?: 'select' | 'buttons'
  }>(),
  {
    dataCy: 'filter-value',
    variant: 'select',
  }
)
const emit = defineEmits<{
  (e: 'change'): void
}>()

const submitResetCounter = inject(FilterSubmitResetCounterKey)
const filterSelected = inject(FilterSelectedKey)
const filterConfig = inject(FilterConfigKey)
const filterData = inject(FilterDataKey)

const componentName = getCurrentInstance()?.type.__name

if (
  isUndefined(submitResetCounter) ||
  isUndefined(filterSelected) ||
  isUndefined(filterData) ||
  isUndefined(filterConfig)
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

const modelValue = computed({
  get() {
    return filterData[props.name]
  },
  set(newValue) {
    filterData[props.name] = newValue
    updateSelected(newValue)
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

const { clearOne } = useFilterClearHelpers()

const clearField = () => {
  clearOne(props.name, filterData, filterConfig)
  updateSelected(filterData[props.name])
}

const isPressed = (value: string | number | boolean) => {
  const current = filterData[props.name]
  return isArray(current) ? (current as (string | number | boolean)[]).includes(value) : current === value
}

const onButtonClick = (value: string | number | boolean) => {
  const current = filterData[props.name]
  if (isArray(current)) {
    const values = current as (string | number | boolean)[]
    const next = isPressed(value) ? values.filter((item) => item !== value) : [...values, value]
    modelValue.value = next as AllowedFilterValues
    return
  }
  modelValue.value = isPressed(value) ? filterConfigCurrent.value.default : value
}

const updateSelected = (newValue: AllowedFilterValues) => {
  // `null` arrives when the filter is reset from outside. Loading a hash clears every field first.
  if (isNull(newValue) || isUndefined(newValue) || (isArray(newValue) && newValue.length === 0)) {
    filterSelected.value.delete(props.name)
    return
  }
  // The hash and a bookmark give 'true' and 'false' back as booleans. Only an option names one: shown as it is,
  // `true` would not be the value the query has.
  if (isBoolean(newValue)) {
    const found = optionOf(newValue)
    if (found) filterSelected.value.set(props.name, [found])
    else filterSelected.value.delete(props.name)
    return
  }
  // A value the options do not have (yet) shows as it is, rather than keeping the chip of the value before.
  const values: (string | number)[] = isArray(newValue) ? newValue : [newValue]
  filterSelected.value.set(
    props.name,
    values.map((value) => optionOf(value) ?? { title: String(value), value })
  )
}

// The hash and a bookmark give a numeric code back as a number, so an option is also found by its text.
const optionOf = (value: string | number | boolean): ValueObjectOption<string | number> | undefined => {
  const found =
    props.items.find((item) => item.value === value) ?? props.items.find((item) => String(item.value) === String(value))
  if (!found) return undefined
  // The chips hold strings and numbers.
  return { title: found.title, value: isBoolean(found.value) ? String(found.value) : found.value }
}

watch(
  () => filterData[props.name],
  (newValue, oldValue) => {
    if (newValue === oldValue) return
    updateSelected(newValue)
  },
  { immediate: true }
)
// A reset or a bookmark drops the chips, and a value it leaves unchanged runs no watcher.
watch(submitResetCounter, () => updateSelected(filterData[props.name]))
// Options loaded from the API arrive after a value restored from the hash or local storage.
watch(
  () => props.items,
  () => updateSelected(filterData[props.name]),
  { deep: true }
)
</script>

<template>
  <div
    v-if="variant === 'buttons'"
    :data-cy="dataCy"
  >
    <div
      v-if="label"
      class="text-body-small text-medium-emphasis mb-1"
    >
      {{ label }}
    </div>
    <VBtnGroup
      role="group"
      :aria-label="label"
      class="w-100"
      density="compact"
      border
      divided
    >
      <VBtn
        v-for="item in items"
        :key="String(item.value)"
        class="flex-1-1-0"
        size="small"
        :active="isPressed(item.value)"
        :aria-pressed="isPressed(item.value)"
        :color="isPressed(item.value) ? 'secondary' : ''"
        :variant="isPressed(item.value) ? 'flat' : 'text'"
        @click.stop="onButtonClick(item.value)"
      >
        {{ item.title }}
      </VBtn>
    </VBtnGroup>
  </div>
  <VAutocomplete
    v-else
    v-model="modelValue"
    :items="items"
    :chips="filterConfigCurrent.multiple"
    :label="label"
    :multiple="filterConfigCurrent.multiple"
    :clearable="!filterConfigCurrent.mandatory"
    :data-cy="dataCy"
    hide-details
    autocomplete="off"
    @click:clear.stop="clearField"
  />
</template>
