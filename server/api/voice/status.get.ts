export default defineEventHandler((event) => ({ configured: !!useRuntimeConfig(event).googleTtsApiKey }))
