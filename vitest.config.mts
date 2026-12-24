import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'url'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import VueI18nPlugin from '@intlify/unplugin-vue-i18n/vite'
import path, { dirname } from 'path'
import { playwright } from '@vitest/browser-playwright'

const _dirname = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [
    vue(),
    vuetify({
      autoImport: true,
    }),
    VueI18nPlugin({
      globalSFCScope: true,
      include: path.resolve(_dirname, './src/locales/**/*.json'),
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: 'localhost',
    watch: {
      usePolling: true,
    },
  },
  optimizeDeps: {
    include: [
      'vue-router',
      'vuetify/components/VApp',
      'vuetify/components/VSnackbarQueue',
      'vuetify/components/VAppBar',
      'vuetify/components/VDivider',
      'vuetify/components/VGrid',
      'vuetify/components/VMain',
      'vuetify/components/VNavigationDrawer',
      'vuetify/locale/adapters/vue-i18n',
      'vuetify/components/VCard',
      'vuetify/components/VAlert',
      'vuetify/components/VIcon',
      'socket.io-client',
      'vuetify/components/VTextField',
      'vuetify/components/VBtn',
      'vuetify/components/VSwitch',
      '@vuelidate/core',
      'vuetify/components/VDialog',
      'vuetify/components/VList',
      'vuetify/components/VForm',
      '@sentry/vue',
      'vuetify/components/VBreadcrumbs',
      'vuetify/components/VCheckbox',
      'vuetify/components/VDataTable',
      '@vueuse/integrations/useSortable',
      'vuetify/components/VChip',
      'vuetify/components/VMenu',
      'vuetify/components/VTooltip',
      'vuetify/components/VToolbar',
      'vuetify/components/VBtnToggle',
      'vuetify/components/VBtnGroup',
      'vuetify/components/VImg',
      'vuetify/components/VProgressCircular',
      'vuetify/components/VProgressLinear',
      'dayjs',
      'dayjs/plugin/utc',
      'dayjs/plugin/customParseFormat',
      'vuetify/components/VAvatar',
      'vuetify/components/VDatePicker',
      'vuetify/components/transitions',
      'vuetify/components/VTextarea',
      'vuetify/components/VAutocomplete',
      '@vuelidate/validators',
      'vuetify/components/VExpansionPanel',
      'vuetify/components/VSelect',
      'vuetify/components/VTable',
      'uuid',
      'dayjs/plugin/duration',
      'rusha',
      'vuetify/components/VTabs',
      'vuetify/components/VWindow',
      'cropperjs',
      'vuetify/components/VCombobox',
      'vuetify/components/VColorPicker',
      'vuetify/components/VSlider',
      'vuetify/components/VLabel',
      'vuetify/components/VRadio',
      'vuetify/components/VRadioGroup',
      'vuetify/components/VBadge',
      // The dependency scan does not finish on this project, so whatever is not listed is found only while the run is
      // already going, and the reload that follows drops the test files the browser was loading.
      '@vue/compiler-dom',
      '@vueuse/core',
      'axios',
      'pinia',
      'vue',
      'vue-i18n',
      'vuetify',
      'vuetify/components',
      'vuetify/directives',
    ],
  },
  test: {
    globals: true,
    // The eslint rule tests run in node, under vitest.config.node.mts: `Linter` is node code and
    // reaches for `process`, which the browser does not have.
    exclude: [
      '**/node_modules/**',
      'src/test/eslint/**',
      'src/test/vite/**',
      'src/test/node/**',
      'scripts/**',
      'doc/**',
    ],
    // v5 default; pinned so it cannot silently flip.
    clearMocks: true,
    silent: 'passed-only',
    setupFiles: ['./src/test/setup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    // The default second runs out on a busy machine; `vi.waitFor` gets the same limit in src/test/setup.ts.
    expect: { poll: { timeout: 5000 } },
    retry: process.env.CI ? 2 : 1,
    isolate: true,
    browser: {
      enabled: true,
      // Chromium collects the iframes of finished test files lazily: over the whole suite one renderer climbed to
      // 2.2 GB and the page crashed under a tight memory limit. Before each file (src/test/setup.ts) a full GC runs
      // when the page holds more than 256 MB of JS heap: about ten per run, no slower, the renderer stays near 1 GB.
      commands: {
        async collectGarbageIfLarge(ctx) {
          const cdp = await ctx.context.newCDPSession(ctx.page)
          const { usedSize } = await cdp.send('Runtime.getHeapUsage')
          if (usedSize > 256 * 1024 * 1024) await cdp.send('HeapProfiler.collectGarbage')
          await cdp.detach()
        },
      },
      provider: playwright(),
      instances: [
        {
          browser: 'chromium',
          headless: process.env.VITEST_HEADED ? false : true,
          provider: playwright({ contextOptions: { timezoneId: 'Europe/Bratislava' } }),
        },
        // The two zones catch mirror halves and neither suffices alone: New York catches a
        // local-time read of a stored day, Bratislava catches a local-time parse of a typed one.
        // No retry here: the date-mode ordering tests should report a flake rather than hide it.
        {
          browser: 'chromium',
          name: 'chromium-utc-minus',
          headless: process.env.VITEST_HEADED ? false : true,
          retry: 0,
          include: [
            'src/domains/ui/datetime/__tests__/ADatetimePicker.test.ts',
            'src/domains/form/__tests__/AFormDatetimePicker.test.ts',
            'src/shared/utils/__tests__/datetimePickerValue.test.ts',
            'src/shared/utils/__tests__/datetime.test.ts',
          ],
          provider: playwright({ contextOptions: { timezoneId: 'America/New_York' } }),
        },
      ],
    },
  },
})
