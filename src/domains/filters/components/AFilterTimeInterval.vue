<script setup lang="ts">
import { computed, inject, nextTick, ref, watch } from 'vue'
import {
  FilterConfigKey,
  FilterDataKey,
  FilterSelectedKey,
  FilterSubmitResetCounterKey,
} from '@/domains/filters/utils/filterInjectionKeys'
import { isArray, isBoolean, isNull, isUndefined } from '@/shared/utils/common'
import { useI18n } from 'vue-i18n'
import { type AllowedFilterValues, useFilterClearHelpers } from '@/domains/filters/composables/filterFactory'
import {
  TimeIntervalSpecialOptions,
  type TimeIntervalToolsValue,
  useFilterTimeIntervalValidators,
  useTimeIntervalOptions,
} from '@/domains/filters/composables/filterTimeIntervalTools'
import ADialogToolbar from '@/domains/ui/components/ADialogToolbar.vue'
import AFormDatetimePicker from '@/domains/form/components/AFormDatetimePicker.vue'
import type { DatetimeUTCNullable } from '@/shared/types/common'
import ARow from '@/domains/ui/components/ARow.vue'
import { dateTimePretty, dateToUtc, isDatetimeUTC } from '@/shared/utils/datetime'
import { useAlerts } from '@/domains/system/composables/alerts'
import type { ValueObjectOption } from '@/shared/types/ValueObject'

const props = withDefaults(
  defineProps<{
    nameFrom: string
    nameUntil: string
    allowed?: TimeIntervalToolsValue[]
    variant?: 'select' | 'buttons'
    placeholder?: string | undefined
    dataCy?: string
  }>(),
  {
    allowed: undefined,
    variant: 'select',
    placeholder: undefined,
    dataCy: 'filter-time-interval',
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
  isUndefined(filterConfig.fields[props.nameFrom]) ||
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterConfig.fields[props.nameUntil]) ||
  isUndefined(filterData) ||
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterData[props.nameFrom]) ||
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss
  isUndefined(filterData[props.nameUntil])
) {
  throw new Error('Incorrect provide/inject config.')
}

const modelValue = computed({
  get() {
    return filterData[props.nameFrom]
  },
  set(newValue) {
    filterData[props.nameFrom] = newValue
    updateSelected(newValue)
    filterConfig.touched = true
    nextTick(() => {
      emit('change')
    })
  },
})

// eslint-disable-next-line vue/no-setup-props-reactivity-loss
const { timeIntervalOptions, getTimeIntervalOption } = useTimeIntervalOptions(props.allowed)
const modelInternal = ref<TimeIntervalToolsValue>(null)
const dialogCustom = ref(false)
// The end of the current minute. The picker keeps the seconds when only the date or time changes,
// and with the current second "until 23:59" became 23:59:17.
const untilNow = () => dateToUtc(Math.floor(Date.now() / 60_000) * 60_000 + 59_000)
const dialogData = ref<{ from: DatetimeUTCNullable; until: DatetimeUTCNullable }>({
  from: null,
  until: untilNow(),
})
const displayFromTo = ref(false)
const rangeText = computed(() => dateTimePretty(dialogData.value.from) + ' - ' + dateTimePretty(dialogData.value.until))

const { v$ } = useFilterTimeIntervalValidators(dialogData)

// The setup above throws unless the field is configured.
const filterConfigCurrent = computed(() => filterConfig.fields[props.nameFrom]!)

const { t } = useI18n()

const label = computed(() => {
  return filterConfigCurrent.value.titleT ? t(filterConfigCurrent.value.titleT) : undefined
})

const { clearOne } = useFilterClearHelpers()
const { showValidationError } = useAlerts()

const onClear = () => {
  clearField()
  filterConfig.touched = true
  // Clearing restores the default, and an absolute default keeps
  // its window. The value does not change, so no watcher runs.
  // Re-derive the display and the chip here, or the control shows "everything" while the query still has the window.
  syncDisplayToValue(filterData[props.nameFrom])
  updateSelected(filterData[props.nameFrom])
}

const onDialogConfirm = () => {
  v$.value.$touch()
  if (v$.value.$invalid) {
    showValidationError()
    return
  }
  displayFromTo.value = true
  dialogCustom.value = false
  filterData[props.nameUntil] = dialogData.value.until
  modelValue.value = dialogData.value.from
}

defineExpose({ onClear })

const onDialogClose = () => {
  dialogCustom.value = false
  syncDisplayToValue(filterData[props.nameFrom])
}

const clearField = () => {
  clearOne(props.nameFrom, filterData, filterConfig)
  clearOne(props.nameUntil, filterData, filterConfig)
  filterSelected.value.delete(props.nameFrom)
}

const updateSelected = (fromValue: AllowedFilterValues) => {
  if (isArray(fromValue) || isBoolean(fromValue)) return
  if (isNull(fromValue) || isUndefined(fromValue)) {
    filterSelected.value.delete(props.nameFrom)
    return
  }
  const found = getTimeIntervalOption(fromValue as TimeIntervalToolsValue)
  if (!found && isDatetimeUTC(fromValue)) {
    const customOption = getTimeIntervalOption(TimeIntervalSpecialOptions.Custom)!
    filterSelected.value.set(props.nameFrom, [
      {
        title: customOption.title + ': ' + rangeText.value,
        value: fromValue,
      },
    ])
    return
  }
  if (!found) return
  filterSelected.value.set(props.nameFrom, [{ title: found.title, value: fromValue }])
}

const onEditInterval = (clear = false) => {
  v$.value.$reset()
  if (clear) {
    dialogData.value.from = null
    dialogData.value.until = untilNow()
  }
  dialogCustom.value = true
}

/** What the control shows is derived from the value, never assumed. */
const syncDisplayToValue = (newValue: AllowedFilterValues) => {
  if (isArray(newValue) || isBoolean(newValue)) return
  displayFromTo.value = false
  if (isUndefined(newValue) || isNull(newValue)) {
    modelInternal.value = null
    return
  }
  const found = getTimeIntervalOption(newValue as TimeIntervalToolsValue)
  const filterDataUntil = filterData[props.nameUntil]
  if (!found && isDatetimeUTC(newValue) && isDatetimeUTC(filterDataUntil)) {
    modelInternal.value = TimeIntervalSpecialOptions.Custom
    dialogData.value.from = newValue
    dialogData.value.until = filterDataUntil
    displayFromTo.value = true
  }
  if (found) {
    modelInternal.value = found.value
  }
}

watch(modelValue, syncDisplayToValue, { immediate: true })

// Reset restores defaults and wipes chips. For an absolute default the value
// does not change, so no watcher runs and the range would show without a chip.
// The wrapper bumps this counter after clearing. It is the only signal that a reset happened.
watch(submitResetCounter, () => {
  syncDisplayToValue(filterData[props.nameFrom])
  updateSelected(filterData[props.nameFrom])
})

watch(
  [() => filterData[props.nameFrom], () => filterData[props.nameUntil]],
  ([fromNewValue, untilNewValue], [fromOldValue, untilOldValue]) => {
    if (fromNewValue === fromOldValue && untilNewValue === untilOldValue) return
    updateSelected(fromNewValue)
  },
  { immediate: true }
)

const onInternalItemChange = (item: ValueObjectOption<TimeIntervalToolsValue>) => {
  if (item.value === TimeIntervalSpecialOptions.Custom) {
    // The shown range stays in the dialog, so it can be adjusted.
    onEditInterval(!displayFromTo.value)
    return
  }
  filterData[props.nameUntil] = null
  modelValue.value = item.value
}

// Reported for a click, Enter and a typed first letter alike. An empty value is not a choice here: Backspace and the
// clear button send it too.
const onSelect = (value: TimeIntervalToolsValue | undefined) => {
  if (isNull(value) || isUndefined(value)) return
  const item = getTimeIntervalOption(value)
  if (item) onInternalItemChange(item)
}

/** What `onSelect` is not told of: *All*, and the chosen item again, which opens the dialog of a custom range. */
const onItemClick = (item: ValueObjectOption<TimeIntervalToolsValue>) => {
  if (isNull(item.value) || item.value === modelInternal.value) onInternalItemChange(item)
}

const buttonItems = computed(() =>
  timeIntervalOptions.value.filter((item) => !isNull(item.value) && item.value !== TimeIntervalSpecialOptions.Custom)
)
const customTitle = computed(() => getTimeIntervalOption(TimeIntervalSpecialOptions.Custom)?.title)

const onQuickClick = (item: ValueObjectOption<TimeIntervalToolsValue>) => {
  if (modelInternal.value === item.value) {
    onClear()
    return
  }
  onInternalItemChange(item)
}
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
        v-for="item in buttonItems"
        :key="String(item.value)"
        class="flex-1-1-0"
        size="small"
        :active="modelInternal === item.value"
        :aria-pressed="modelInternal === item.value"
        :color="modelInternal === item.value ? 'secondary' : ''"
        :variant="modelInternal === item.value ? 'flat' : 'text'"
        @click.stop="onQuickClick(item)"
      >
        {{ item.title }}
      </VBtn>
      <VBtn
        v-if="customTitle"
        size="small"
        :aria-label="customTitle"
        :active="displayFromTo"
        :aria-pressed="displayFromTo"
        :color="displayFromTo ? 'secondary' : ''"
        :variant="displayFromTo ? 'flat' : 'text'"
        @click.stop="onEditInterval(!displayFromTo)"
      >
        <VIcon icon="mdi-calendar" />
        <VTooltip
          activator="parent"
          location="bottom"
        >
          {{ customTitle }}
        </VTooltip>
      </VBtn>
    </VBtnGroup>
    <VChip
      v-if="displayFromTo"
      size="small"
      closable
      close-label="common.button.remove"
      class="mt-2"
      @click="onEditInterval()"
      @click:close="onClear"
    >
      {{ rangeText }}
    </VChip>
  </div>
  <VSelect
    v-else
    :model-value="modelInternal"
    item-title="title"
    item-value="value"
    :label="label"
    :clearable="!isNull(modelInternal)"
    no-filter
    :data-cy="dataCy"
    :items="timeIntervalOptions"
    hide-details
    autocomplete="off"
    @update:model-value="onSelect"
    @click:clear.stop="onClear"
  >
    <template
      v-if="displayFromTo"
      #selection
    >
      {{ rangeText }}
    </template>
    <template #item="{ props: itemProps, internalItem }">
      <VListItem
        v-bind="itemProps"
        @click="onItemClick(internalItem)"
      />
    </template>
  </VSelect>
  <VDialog
    v-if="dialogCustom"
    :model-value="true"
    width="auto"
    :min-width="360"
    @keydown.esc="onDialogClose"
  >
    <VCard>
      <ADialogToolbar @cancel="onDialogClose">
        <slot name="title">
          {{ label }}
        </slot>
      </ADialogToolbar>
      <VCardText>
        <ARow>
          <AFormDatetimePicker
            v-model="dialogData.from"
            :v="v$.dialogData.from"
            :label="t('common.filter.timeInterval.from')"
            required
          />
        </ARow>
        <ARow>
          <AFormDatetimePicker
            v-model="dialogData.until"
            :v="v$.dialogData.until"
            :label="t('common.filter.timeInterval.until')"
            last-minute-moment
            required
          />
        </ARow>
      </VCardText>
      <VCardActions>
        <VSpacer />
        <ABtnTertiary
          data-cy="button-cancel"
          @click.stop="onDialogClose"
        >
          {{ t('common.button.cancel') }}
        </ABtnTertiary>
        <ABtnPrimary
          data-cy="button-confirm"
          @click.stop="onDialogConfirm"
        >
          {{ t('common.button.confirm') }}
        </ABtnPrimary>
      </VCardActions>
    </VCard>
  </VDialog>
</template>
