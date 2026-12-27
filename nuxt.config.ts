// https://nuxt.com/docs/api/configuration/nuxt-config
import tailwindcss from '@tailwindcss/vite'
import { localeRu } from './app/theme/primeLocales'
import { PremiumPreset } from './app/theme/premium'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  ssr: false,

  nitro: {
    preset: 'cloudflare_pages',
    cloudflare: {
      deployConfig: true,
      nodeCompat: true,
    },
    // HTML отдаёт Worker (см. _routes.json) — _headers на него не действует.
    routeRules: {
      '/**': {
        headers: {
          // Хранить можно, но онлайн HTML всегда сверяется с сервером.
          'Cache-Control': 'no-cache',
        },
      },
      '/_nuxt/**': {
        headers: {
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      },
      '/_nuxt/builds/**': {
        headers: {
          'Cache-Control': 'no-cache',
        },
      },
      '/sw.js': {
        headers: {
          'Cache-Control': 'no-cache',
        },
      },
    },
  },

  experimental: {
    // Telegram WebView кеширует HTML/JSON агрессивно: авто-reload по outdated
    // build + chunkError легко превращается в «вечное обновление».
    checkOutdatedBuildInterval: false,
    // Один контролируемый reload при битом чанке — см. plugins/chunk-error-reload.client.ts
    emitRouteChunkError: 'manual',
  },

  // Early paint fallbacks (critical boot also injected via server/plugins/html-boot-theme.ts)
  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'Worship',
      meta: [
        {
          name: 'viewport',
          content:
            'width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no, interactive-widget=overlays-content',
        },
        { name: 'theme-color', content: '#efeff4' },
        { name: 'color-scheme', content: 'light dark' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'Worship' },
        { property: 'og:title', content: 'Worship' },
        { property: 'og:type', content: 'website' },
        { property: 'og:image', content: '/favicon.svg' },
        { name: 'twitter:card', content: 'summary' },
        { name: 'twitter:title', content: 'Worship' },
        { name: 'twitter:image', content: '/favicon.svg' },
      ],
      link: [
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'apple-touch-icon', href: '/favicon.svg' },
        { rel: 'mask-icon', href: '/favicon.svg', color: '#6420b7' },
        { rel: 'shortcut icon', href: '/favicon.ico' },
      ],
    },
  },

  modules: ['@primevue/nuxt-module', '@pinia/nuxt', '@vueuse/nuxt', '@nuxt/eslint'],

  components: [
    {
      path: '~/components',
      pathPrefix: false,
    },
  ],

  css: ['~/assets/css/main.css'],

  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      include: [
        '@iconify/vue',
        '@supabase/supabase-js',
        '@tma.js/sdk-vue',
        '@vue/devtools-core',
      ],
    },
    server: {
      // Cloudflare quick tunnels use rotating *.trycloudflare.com hosts
      allowedHosts: ['.trycloudflare.com'],
    },
  },

  runtimeConfig: {
    supabaseServiceRoleKey: process.env.NUXT_SUPABASE_SERVICE_ROLE_KEY || '',
    telegramBotToken: process.env.NUXT_TELEGRAM_BOT_TOKEN || '',
    // Secret for X-Telegram-Bot-Api-Secret-Token (setWebhook secret_token)
    telegramWebhookSecret: process.env.NUXT_TELEGRAM_WEBHOOK_SECRET || '',
    // HTTPS Mini App URL for web_app buttons; falls back to request origin
    telegramMiniAppUrl: process.env.NUXT_TELEGRAM_MINI_APP_URL || '',
    // Comma-separated telegram ids for notify allowlist (empty = all members)
    telegramNotifyAllowlist: process.env.NUXT_TELEGRAM_NOTIFY_ALLOWLIST || '',
    public: {
      supabaseUrl:
        process.env.NUXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '',
      supabaseAnonKey:
        process.env.NUXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.SUPABASE_KEY ||
        '',
      // Local browser mock only. Server also refuses mock/dev-session when NODE_ENV=production.
      allowTelegramDevMock: process.env.NUXT_PUBLIC_ALLOW_TELEGRAM_DEV_MOCK === 'true',
      // Bot username without @ — for t.me/?startapp= invite links (not secret)
      telegramBotUsername:
        process.env.NUXT_PUBLIC_TELEGRAM_BOT_USERNAME || 'worship_team_helper_bot',
    },
  },

  primevue: {
    // Только используемые компоненты и их внутренние зависимости — меньше CSS в HTML.
    components: {
      include: ['Badge', 'Button', 'DatePicker', 'IconField', 'InputIcon', 'InputText', 'Select', 'Toast', 'VirtualScroller'],
    },
    directives: { include: ['ripple'] },
    composables: { include: ['useToast'] },
    options: {
      ripple: true,
      locale: localeRu,
      theme: {
        preset: PremiumPreset,
        options: {
          darkModeSelector: '.app-dark',
          cssLayer: false,
        },
      },
    },
  },
})
