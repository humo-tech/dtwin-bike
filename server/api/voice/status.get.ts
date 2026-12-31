export default defineEventHandler((event) => {
  const { geminiApiKey, googleTtsApiKey } = useRuntimeConfig(event)
  return { configured: !!geminiApiKey && !!googleTtsApiKey }
})
