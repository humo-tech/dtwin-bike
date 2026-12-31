export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[1-9]\d*$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad activity id' })
  const res = await garmin(event, `/download-service/files/activity/${id}`, 'application/zip, application/octet-stream')
  setHeader(event, 'Content-Type', 'application/zip')
  return Buffer.from(await res.arrayBuffer())
})
