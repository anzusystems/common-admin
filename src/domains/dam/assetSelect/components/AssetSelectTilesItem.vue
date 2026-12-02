<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import type { AssetSelectListItem } from '@/domains/dam/assetSelect/store/assetSelectStore'
import { useAssetItemActions } from '@/domains/dam/assetSelect/composables/assetSelectItemActions'
import AssetImagePreview from '@/domains/dam/assetSelect/components/AssetImagePreview.vue'
import type { DocId } from '@/shared/types/common'
import { computed, toRef } from 'vue'

const props = withDefaults(
  defineProps<{
    index: number
    item: AssetSelectListItem
    showMetaIcons?: boolean
  }>(),
  {
    showMetaIcons: false,
  }
)

const emit = defineEmits<{
  (e: 'itemClick', data: { assetId: DocId; index: number }): void
}>()

const { t } = useI18n()

const IMAGE_HEIGHT = 200

const onItemClick = () => {
  emit('itemClick', { assetId: asset.value.id, index: props.index })
}

const item = toRef(props, 'item')

const {
  asset,
  assetType,
  assetStatus,
  imageProperties,
  licenceBadge,
  sourceBadges,
  disabledReason,
  singleUse,
  singleUseUsageCount,
} = useAssetItemActions(item)

const aspectRatioStyle = computed(() => {
  const width = props.item.asset.assetFileProperties?.width ?? 0
  const height = props.item.asset.assetFileProperties?.height ?? 0
  return width > 0 && height > 0 ? { '--asset-ratio': width / height } : undefined
})
</script>

<template>
  <div
    class="asset-list-tiles__item asset-list-tiles__item--pointer"
    :class="{
      'asset-list-tiles__item--selected': item.selected,
      'asset-list-tiles__item--active': item.active,
      'asset-list-tiles__item--disabled': disabledReason,
    }"
    :title="disabledReason ?? undefined"
    :style="aspectRatioStyle"
    @click.stop.exact="onItemClick"
  >
    <div class="asset-list-tiles__item-card">
      <div
        v-if="item.selected"
        class="asset-list-tiles__selected-triangle"
      >
        <div class="asset-list-tiles__selected-triangle__bg" />
        <VIcon
          class="asset-list-tiles__selected-triangle__icon"
          icon="mdi-check"
          color="white"
          size="large"
        />
      </div>
      <AssetImagePreview
        :asset-type="assetType"
        :asset-status="assetStatus"
        :src="imageProperties.url"
        :background-color="imageProperties.bgColor"
        :width="imageProperties.width"
        :height="imageProperties.height"
        :fallback-height="IMAGE_HEIGHT"
        :asset-file-properties="item.asset.assetFileProperties"
        :show-meta-icons="showMetaIcons"
        :licence-badge="licenceBadge"
        :source-badges="sourceBadges"
        :single-use="singleUse"
        :single-use-usage-count="singleUseUsageCount"
      />
      <div class="asset-list-tiles__item-text text-body-small px-2 py-1">
        <div class="d-flex align-center justify-space-between position-relative">
          <div
            class="text-truncate"
            data-cy="asset-tile-title"
          >
            {{ asset.texts.displayTitle || t('common.damImage.asset.list.noTitle') }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
