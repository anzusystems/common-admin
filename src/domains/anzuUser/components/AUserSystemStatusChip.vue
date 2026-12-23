<script lang="ts" setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  resolveUserSystemState,
  UserSystemState,
  type UserSystemAxes,
  type UserSystemStateType,
} from '@/domains/anzuUser/utils/userSystemState'

const props = defineProps<{
  axes: UserSystemAxes
}>()

const { t } = useI18n()

const state = computed<UserSystemStateType>(() => resolveUserSystemState(props.axes))

/**
 * Shared appearance for the "other systems" table, cross-system rows, bulk-action rows and the log.
 * A text chip, not a tooltip: tooltips do not work on touch, cannot be scanned
 * down a column, and would make "no account here" and "no access" look alike.
 */
const APPEARANCE: Record<UserSystemStateType, { color: string; icon: string; muted: boolean }> = {
  [UserSystemState.Loading]: { color: 'default', icon: 'mdi-dots-horizontal', muted: true },
  [UserSystemState.Enabled]: { color: 'success', icon: 'mdi-check-circle-outline', muted: false },
  [UserSystemState.Disabled]: { color: 'warning', icon: 'mdi-alert-circle-outline', muted: false },
  [UserSystemState.Absent]: { color: 'default', icon: 'mdi-close-circle-outline', muted: false },
  [UserSystemState.Forbidden]: { color: 'default', icon: 'mdi-cancel', muted: false },
  [UserSystemState.Unauthenticated]: { color: 'warning', icon: 'mdi-account-alert-outline', muted: false },
  [UserSystemState.Unavailable]: { color: 'error', icon: 'mdi-alert-outline', muted: false },
  [UserSystemState.ConfigDisabled]: { color: 'default', icon: 'mdi-cancel', muted: true },
}

const appearance = computed(() => APPEARANCE[state.value])
</script>

<template>
  <VChip
    :color="appearance.color"
    close-label="common.button.remove"
    :prepend-icon="appearance.icon"
    :class="{ 'text-disabled': appearance.muted }"
    :data-cy="`user-system-state-${state}`"
    label
    size="small"
  >
    {{ t(`common.userSystem.state.${state}`) }}
  </VChip>
</template>
