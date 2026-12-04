<script lang="ts" setup>
import AssetSelectTilesItem from '@/domains/dam/assetSelect/components/AssetSelectTilesItem.vue'
import { useGridView } from '@/domains/dam/assetSelect/composables/assetSelectGridView'
import { useAssetSelectActions } from '@/domains/dam/assetSelect/composables/assetSelectListActions'
import { useI18n } from 'vue-i18n'
import type { IntegerId } from '@/shared/types/common'
import { useDamConfigName } from '@/domains/dam/composables/damConfigName'

withDefaults(
  defineProps<{
    extSystem: IntegerId
  }>(),
  {}
)

const { gridView } = useGridView()
const { onItemClick, assetListItems, loader } = useAssetSelectActions(useDamConfigName())

const { t } = useI18n()
</script>

<template>
  <div
    class="asset-list-tiles"
    :class="'asset-list-tiles--' + gridView"
  >
    <AssetSelectTilesItem
      v-for="(item, index) in assetListItems"
      :key="item.asset.id"
      :index="index"
      :item="item"
      show-meta-icons
      @item-click="onItemClick($event, extSystem)"
    />
  </div>
  <div
    v-if="!loader && assetListItems.length === 0"
    class="text-body-large d-flex w-100 h-100 align-center justify-center"
  >
    {{ t('common.assetSelect.meta.texts.noItemsFound') }}
  </div>
</template>

<style lang="scss">
// css similar to '.dam-image-grid' in admin-dam, for now renamed here to new class to avoid conflicts
// consider refactor later according how much different both versions will be

$class-name-root: 'asset-list-tiles';
$bg-color-light: #fff;
$bg-color-dark: #1e1e1e;
$bg-color-image-light: #eef0f2;
$bg-color-image-dark: #2a2a2a;
$border-color-light: #e8e9ea;
$border-color-dark: #2c2c2c;
$shadow-color-light: #959595;
$shadow-color-dark: #3d3d3d;
$bg-color-actions-light: #fff;
$bg-color-actions-dark: #1a1a1a;

.#{$class-name-root} {
  display: flex;
  flex-wrap: wrap;
  max-width: 100%;
  padding: 2px;

  &__item {
    user-select: none;
    flex-grow: 2;
    max-width: 600px;
    padding: 10px;
    position: relative;
    overflow: hidden;
    min-width: 200px;
    min-height: 260px;

    &-card {
      border-radius: 5px;
      overflow: hidden;

      img.anzu-common-asset-image__img {
        display: block;
        height: 200px;
        min-width: 100%;
        object-fit: cover;
        width: 100%;
      }

      &:hover {
        .#{$class-name-root}__item-card-actions {
          display: block;
        }
      }

      &-actions {
        border-radius: 4px;
        position: absolute;
        top: -2px;
        right: -5px;
        display: none;
        overflow: hidden;
      }
    }

    &-text,
    &-text .text-truncate {
      font-weight: 500;
      line-height: 30px;
      min-height: 38px;
      max-height: 38px;
    }

    &--pointer {
      cursor: pointer;
    }

    // Dimmed, not blocked: the tile stays clickable so the detail panel can explain why it cannot be used.
    &--disabled {
      opacity: 0.5;
    }
  }

  &--thumbnail {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    width: 100%;

    .#{$class-name-root}__item {
      min-width: unset;
      max-width: unset;

      img:not(.img-svg) {
        object-fit: contain;
        background-color: transparent !important;
      }
    }
  }

  // Each tile grows by its aspect ratio, so a row scales as one block and no photo is cropped.
  &--masonry {
    $native-ratio: var(--asset-ratio, 1.7778);

    align-items: flex-start;

    &::after {
      content: '';
      flex: 1000000 1 0;
    }

    .#{$class-name-root}__item {
      flex: $native-ratio 1 calc(200px * #{$native-ratio} + 22px);
      min-width: 0;
      max-width: calc(300px * #{$native-ratio} + 22px);
      min-height: 0;
    }

    .#{$class-name-root}__item-text {
      width: 0;
      min-width: 100%;

      .text-truncate {
        min-width: 0;
      }
    }

    // The box keeps the ratio the row was laid out by. An asset without dimensions (audio) is laid out
    // as 16:9, so its cover sits inside that box instead of growing the tile taller than the row.
    img.anzu-common-asset-image__img {
      height: auto;
      aspect-ratio: $native-ratio;
      object-fit: contain;
      background-color: transparent !important;
    }

    .asset-image--placeholder {
      position: relative;
      height: auto !important;
      aspect-ratio: $native-ratio;
    }

    .asset-image__meta-icons-absolute {
      top: auto;
      bottom: 7px;
    }
  }

  .#{$class-name-root}__selected-triangle {
    position: absolute;
    top: 10px;
    right: 10px;
    z-index: 1;

    &__bg {
      content: '';
      width: 0;
      height: 0;
      border-style: solid;
      border-width: 0 60px 60px 0;
      border-color: transparent #608a32 transparent transparent;
      top: 0;
      right: 0;
      position: absolute;
    }

    &__icon {
      position: absolute;
      display: block;
      width: 16px;
      height: 16px;
      top: -3px;
      right: 0;
    }
  }
}

.v-theme--light {
  .#{$class-name-root} {
    &__item {
      &-card {
        background-color: $bg-color-light;
        border: 1px solid $border-color-light;

        .anzu-common-asset-image {
          background-color: $bg-color-image-light;
        }

        &:hover {
          box-shadow: 0 0 3px 1px $shadow-color-light;
        }

        &-actions {
          background-color: $bg-color-actions-light;
        }
      }

      &--selected {
        .#{$class-name-root}__item-card {
          border-color: #608a32;
        }
      }

      &--active {
        .#{$class-name-root}__item-card {
          border-color: blue;
        }
      }
    }
  }
}

.v-theme--dark {
  .#{$class-name-root} {
    &__item {
      &-card {
        background-color: $bg-color-dark;
        border: 1px solid $border-color-dark;

        .anzu-common-asset-image {
          background-color: $bg-color-image-dark;
        }

        &:hover {
          box-shadow: 0 0 3px 1px $shadow-color-dark;
        }

        &-actions {
          background-color: $bg-color-actions-dark;
        }
      }

      &--selected {
        .#{$class-name-root}__item-card {
          border-color: #608a32;
        }
      }

      &--active {
        .#{$class-name-root}__item-card {
          border-color: blue;
        }
      }
    }
  }
}
</style>
