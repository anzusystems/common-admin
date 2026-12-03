<script lang="ts" setup>
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
</script>

<template>
  <VExpansionPanels class="v-expansion-panels--compact v-expansion-panels--filter-more mt-3">
    <VExpansionPanel
      elevation="0"
      :title="t('common.button.advancedFilters')"
    >
      <VExpansionPanelText eager>
        <slot />
      </VExpansionPanelText>
    </VExpansionPanel>
  </VExpansionPanels>
</template>
