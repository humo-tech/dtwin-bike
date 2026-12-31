export default defineEventHandler((event) => ({ configured: !!useRuntimeConfig(event).intervalsApiKey }))
