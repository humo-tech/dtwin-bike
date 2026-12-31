import type { Course } from './course'
import type { LngLat } from './geo'

export function readGpx(text: string): { line: LngLat[]; name?: string } {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('GPX を読めません')
  const pick = (tag: string) =>
    [...doc.getElementsByTagNameNS('*', tag)].map((p) => [Number(p.getAttribute('lon')), Number(p.getAttribute('lat'))] as LngLat)
  const track = pick('trkpt')
  const line = track.length ? track : pick('rtept')
  if (line.length < 2) throw new Error('GPX にルートがありません')
  return { line, name: doc.querySelector('trk > name, rte > name, metadata > name')?.textContent?.trim() || undefined }
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function writeGpx(name: string, c: Course): string {
  const pts = c.points.map((p, i) => `<trkpt lat="${p[1].toFixed(6)}" lon="${p[0].toFixed(6)}"><ele>${c.ele[i]!.toFixed(1)}</ele></trkpt>`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="dtwin bike" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${escape(name)}</name><trkseg>
${pts.join('\n')}
</trkseg></trk></gpx>`
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[/\\:]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
