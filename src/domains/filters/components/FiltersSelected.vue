<script lang="ts" setup>
import { computed, inject } from 'vue'
import { FilterConfigKey, FilterDataKey, FilterSelectedKey } from '@/domains/filters/utils/filterInjectionKeys'
import { isArray, isUndefined } from '@/shared/utils/common'
import { useI18n } from 'vue-i18n'
import { useFilterClearHelpers } from '@/domains/filters/composables/filterFactory'

const filterConfig = inject(FilterConfigKey)
const filterData = inject(FilterDataKey)
const filterSelected = inject(FilterSelectedKey)

if (isUndefined(filterConfig) || isUndefined(filterData) || isUndefined(filterSelected)) {
  throw new Error('Incorrect provide/inject config.')
}

const { t } = useI18n()

const getTitleFromConfig = (name: string) => {
  const titleT = filterConfig.fields?.[name]?.titleT
  if (titleT) return t(titleT)
  return name
}

const selectedArray = computed(() => {
  const fieldOrder = Object.keys(filterConfig.fields)
  return Array.from(filterSelected.value)
    .filter(([key]) => filterConfig.fields?.[key]?.render?.selected !== false)
    .filter(([key]) => filterConfig.fields?.[key]?.render?.selectedAtDefault !== false || differsFromDefault(key))
    .map(([key, valueArray]) => ({
      name: key,
      title: getTitleFromConfig(key),
      options: valueArray,
    }))
    .sort((a, b) => fieldOrder.indexOf(a.name) - fieldOrder.indexOf(b.name))
})

const { clearOneFilterSelected, isClearable } = useFilterClearHelpers()

// In any order. An empty default has no chip to keep.
const isArrayDefault = (value: unknown[], defaultValue: unknown) =>
  isArray(defaultValue) &&
  defaultValue.length > 0 &&
  value.length === defaultValue.length &&
  value.every((item) => defaultValue.includes(item))

/**
 * Clearing restores the default. On a field already at its non-null default, the close
 * button would drop the chip, write the same value, and the chip would come back.
 * Arrays differ: closing one chip removes one option. An array holding exactly its default shows the default view and
 * has no close button either: closing removed a default option, as `status: [with_file]` of admin-dam's asset list
 * (#87746). Once it holds another option, every chip can be closed again.
 */
const canClear = (name: string) => isClearable(name, filterConfig) && differsFromDefault(name)

// Called only for a field that has a chip, so its config is there.
const differsFromDefault = (name: string) => {
  const config = filterConfig.fields[name]!
  // A time interval is a pair sharing one chip, and clearing writes the default into both.
  // Only `until` may differ, because the custom dialog opens prefilled. The button still has work then.
  if (config.type === 'timeInterval' && config.related) {
    // `createFilter` checked that the related field is configured.
    const related = filterConfig.fields[config.related]!
    if (filterData[config.related] !== related.default) return true
  }
  const value = filterData[name]
  if (isArray(value)) return !isArrayDefault(value, config.default)
  return value !== config.default
}

const clickClose = (name: string, optionValue: number | string) => {
  clearOneFilterSelected(name, optionValue, filterData, filterConfig, filterSelected)
  filterConfig.touched = true
}
</script>

<template>
  <div
    v-for="item in selectedArray"
    :key="item.name"
    class="a-selected-filters"
  >
    <div class="a-selected-filters__label text-body-small">{{ item.title }}:</div>
    <div
      v-for="option in item.options"
      :key="option.value"
      class="a-selected-filters__chips"
    >
      <VChip
        v-if="canClear(item.name)"
        closable
        close-label="common.button.remove"
        size="small"
        class="a-selected-filters__chip"
        @click:close.stop="clickClose(item.name, option.value)"
      >
        <template #close>
          <VIcon
            size="16"
            icon="mdi-close-circle"
          />
        </template>
        {{ option.title }}
      </VChip>
      <VChip
        v-else
        size="small"
        class="a-selected-filters__chip"
      >
        {{ option.title }}
      </VChip>
    </div>
  </div>
</template>

<style lang="scss">
.a-selected-filters {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  background: #f5f5f5;
  border-radius: 20px;
  padding: 4px 4px 4px 12px;
  margin: 0 4px 2px 0;
  gap: 8px;
  max-width: 100%;

  &__label {
    white-space: nowrap;
  }

  &__chips {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }

  &__chip {
    background: white;
    box-shadow: none;

    .v-chip__content {
      display: block;
      max-width: 40vw;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    &:hover .v-chip__close {
      opacity: 0.8;
    }
  }

  .v-chip__close {
    opacity: 0.3;
    transition: opacity 0.2s;
  }
}

// Values above are hardcoded light, which renders white-on-white in dark theme.
.v-theme--dark .a-selected-filters {
  background: rgb(var(--v-theme-on-surface), 0.08);

  .a-selected-filters__chip {
    background: rgb(var(--v-theme-on-surface), 0.16);
    color: rgb(var(--v-theme-on-surface));
  }
}
</style>
