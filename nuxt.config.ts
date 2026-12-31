export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  // Everything here is WebGL, Web Bluetooth and IndexedDB; the server only proxies Garmin
  ssr: false,
  app: {
    head: {
      htmlAttrs: { lang: 'ja' },
      title: 'dtwin bike',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  css: ['maplibre-gl/dist/maplibre-gl.css', '~/assets/main.css'],
  runtimeConfig: {
    garminApiKey: '', // NUXT_GARMIN_API_KEY
  },
  typescript: { strict: true },
})
