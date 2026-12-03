<script lang="ts" setup>
import { useAssetSelectActions } from '@/domains/dam/assetSelect/composables/assetSelectListActions'
import { computed, watch } from 'vue'
import { useAssetSelectStore } from '@/domains/dam/assetSelect/store/assetSelectStore'
import { storeToRefs } from 'pinia'
import AFilterBooleanSelect from '@/domains/filters/components/AFilterBooleanSelect.vue'
import AFilterString from '@/domains/filters/components/AFilterString.vue'
import DamKeywordFilterRemoteAutocomplete from '@/domains/dam/keyword/components/DamKeywordFilterRemoteAutocomplete.vue'
import DamAuthorFilterRemoteAutocomplete from '@/domains/dam/author/components/DamAuthorFilterRemoteAutocomplete.vue'
import DamUserFilterRemoteAutocomplete from '@/domains/dam/user/components/DamUserFilterRemoteAutocomplete.vue'
import AssetDistributionServiceNameFilter from '@/domains/dam/assetSelect/components/AssetDistributionServiceNameFilter.vue'
import { DamAssetType } from '@/domains/dam/types/Asset'
import FilterPodcastRemoteAutocomplete from '@/domains/dam/assetSelect/components/FilterPodcastRemoteAutocomplete.vue'
import AFilterTimeInterval from '@/domains/filters/components/AFilterTimeInterval.vue'
import AFilterMore from '@/domains/filters/components/AFilterMore.vue'
import { TimeIntervalQuickOptions } from '@/domains/filters/composables/filterTimeIntervalTools'
import { useCommonAdminCoreDamOptions } from '@/domains/dam/composables/commonAdminCoreDamOptions'
import { useDamConfigName } from '@/domains/dam/composables/damConfigName'
import AFilterValueObjectOptionsSelect from '@/domains/filters/components/AFilterValueObjectOptionsSelect.vue'
import { useImageOrientation } from '@/domains/dam/asset/valueObject/ImageOrientation'
import { ImageMinHeightOptions, ImageMinWidthOptions } from '@/domains/dam/assetSelect/filter/AssetFilter'
import { useI18n } from 'vue-i18n'

const props = withDefaults(
  defineProps<{
    cols?: number | string
    useConfigLayout?: boolean
    hideTextSearch?: boolean
    enabledFilters?: string[] | undefined
    configName?: string
  }>(),
  {
    cols: 12,
    useConfigLayout: false,
    hideTextSearch: false,
    enabledFilters: undefined,
    configName: undefined,
  }
)
// eslint-disable-next-line vue/no-setup-props-reactivity-loss
const damConfigName = useDamConfigName(props.configName)

const { filterData, filterConfig } = useAssetSelectActions(damConfigName)

const { assetListEnabledFilters } = useCommonAdminCoreDamOptions(damConfigName)

const isFilterEnabled = (name: string) => {
  const filters = props.enabledFilters ?? assetListEnabledFilters
  if (!filters) return true
  return filters.includes(name)
}

const colProps = (name: keyof typeof filterConfig.fields) => {
  if (!props.useConfigLayout) {
    return { cols: props.cols }
  }
  const render = filterConfig.fields[name]?.render
  return {
    cols: render?.xs || 12,
    sm: render?.sm || 6,
    md: render?.md || 4,
    lg: render?.lg || 3,
    xl: render?.xl || 2,
  }
}

const assetSelectStore = useAssetSelectStore()
const { selectedSelectConfig, selectedLicenceIds, assetType } = storeToRefs(assetSelectStore)

const extSystem = computed(() => selectedSelectConfig.value?.extSystem)
// Inputs whose options depend on the browsed licences are drawn anew for other licences.
const licencesKey = computed(() => selectedLicenceIds.value.join('-'))

watch(extSystem, (newValue, oldValue) => {
  if (newValue !== oldValue) {
    filterData.keywordIds = []
    filterData.authorIds = []
    filterData.sourceIds = []
  }
})

const { t } = useI18n()
const { imageOrientationOptions } = useImageOrientation()
const isImage = computed(() => assetType.value === DamAssetType.Image)

// Only an image has dimensions: hidden filters must not keep filtering video or audio. They stay mounted (v-show),
// so their chips follow the cleared value.
watch(isImage, (newValue) => {
  if (newValue) return
  filterData.widthFrom = null
  filterData.heightFrom = null
  filterData.orientation = []
})

const idHint = computed(() =>
  filterData.assetAndMainFileIds ? t('common.assetSelect.filter.idIgnoresOthers') : undefined
)

const moreFiltersShown = computed(() => ({
  orientation: isFilterEnabled('orientation'),
  createdByIds: isFilterEnabled('createdByIds'),
  described: isFilterEnabled('described'),
  visible: isFilterEnabled('visible'),
  generatedBySystem: isFilterEnabled('generatedBySystem'),
  distributedInServices:
    (assetType.value === DamAssetType.Audio || assetType.value === DamAssetType.Video) &&
    isFilterEnabled('distributedInServices'),
  podcastIds: !!extSystem.value && assetType.value === DamAssetType.Audio && isFilterEnabled('podcastIds'),
}))

const showMoreFilters = computed(() => Object.values(moreFiltersShown.value).some(Boolean))
</script>

<template>
  <VRow>
    <VCol
      v-if="!hideTextSearch && isFilterEnabled('text')"
      v-bind="colProps('text')"
    >
      <AFilterString name="text" />
    </VCol>
    <VCol
      v-if="isFilterEnabled('createdAtFrom')"
      v-bind="colProps('createdAtFrom')"
    >
      <AFilterTimeInterval
        name-from="createdAtFrom"
        name-until="createdAtUntil"
        :allowed="TimeIntervalQuickOptions"
        variant="buttons"
      />
    </VCol>
    <template v-if="extSystem">
      <VCol
        v-if="isFilterEnabled('sourceIds')"
        v-bind="colProps('sourceIds')"
      >
        <DamAuthorFilterRemoteAutocomplete
          :key="extSystem"
          name="sourceIds"
          :ext-system="extSystem"
          source
        />
      </VCol>
      <VCol
        v-if="isFilterEnabled('authorIds')"
        v-bind="colProps('authorIds')"
      >
        <DamAuthorFilterRemoteAutocomplete
          :key="extSystem"
          name="authorIds"
          :ext-system="extSystem"
        />
      </VCol>
      <VCol
        v-if="isFilterEnabled('keywordIds')"
        v-bind="colProps('keywordIds')"
      >
        <DamKeywordFilterRemoteAutocomplete
          :key="extSystem"
          name="keywordIds"
          :ext-system="extSystem"
        />
      </VCol>
    </template>
    <VCol
      v-if="isFilterEnabled('assetAndMainFileIds')"
      v-bind="colProps('assetAndMainFileIds')"
    >
      <AFilterString
        name="assetAndMainFileIds"
        :hint="idHint"
      />
    </VCol>
    <VCol
      v-if="isFilterEnabled('widthFrom')"
      v-show="isImage"
      v-bind="colProps('widthFrom')"
    >
      <AFilterValueObjectOptionsSelect
        name="widthFrom"
        :items="ImageMinWidthOptions"
        variant="buttons"
      />
    </VCol>
    <VCol
      v-if="isFilterEnabled('heightFrom')"
      v-show="isImage"
      v-bind="colProps('heightFrom')"
    >
      <AFilterValueObjectOptionsSelect
        name="heightFrom"
        :items="ImageMinHeightOptions"
        variant="buttons"
      />
    </VCol>
  </VRow>
  <AFilterMore v-if="showMoreFilters">
    <VRow>
      <VCol
        v-if="moreFiltersShown.orientation"
        v-show="isImage"
        v-bind="colProps('orientation')"
      >
        <AFilterValueObjectOptionsSelect
          name="orientation"
          :items="imageOrientationOptions"
          variant="buttons"
        />
      </VCol>
      <VCol
        v-if="moreFiltersShown.createdByIds"
        v-bind="colProps('createdByIds')"
      >
        <DamUserFilterRemoteAutocomplete name="createdByIds" />
      </VCol>
      <VCol
        v-if="moreFiltersShown.described"
        v-bind="colProps('described')"
      >
        <AFilterBooleanSelect name="described" />
      </VCol>
      <VCol
        v-if="moreFiltersShown.visible"
        v-bind="colProps('visible')"
      >
        <AFilterBooleanSelect name="visible" />
      </VCol>
      <VCol
        v-if="moreFiltersShown.generatedBySystem"
        v-bind="colProps('generatedBySystem')"
      >
        <AFilterBooleanSelect name="generatedBySystem" />
      </VCol>
      <VCol
        v-if="moreFiltersShown.distributedInServices"
        v-bind="colProps('distributedInServices')"
      >
        <AssetDistributionServiceNameFilter
          :key="licencesKey"
          name="distributedInServices"
        />
      </VCol>
      <VCol
        v-if="extSystem && moreFiltersShown.podcastIds"
        v-bind="colProps('podcastIds')"
      >
        <FilterPodcastRemoteAutocomplete
          :key="licencesKey"
          :ext-system="extSystem"
          :licence-ids="selectedLicenceIds"
          name="podcastIds"
        />
      </VCol>
    </VRow>
  </AFilterMore>
</template>
