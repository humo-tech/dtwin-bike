// On GitHub Pages there are only files: no Garmin, and a coach only with the rider's own keys
const pages = process.env.NITRO_PRESET === 'github_pages'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  // Everything here is WebGL, Web Bluetooth and IndexedDB; the server only proxies Garmin and the coach's voice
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
    geminiApiKey: '', // NUXT_GEMINI_API_KEY
    googleTtsApiKey: '', // NUXT_GOOGLE_TTS_API_KEY
    coachVoice: 'Laomedeia', // NUXT_COACH_VOICE
    public: { hasServer: !pages },
  },
  typescript: { strict: true },
})
