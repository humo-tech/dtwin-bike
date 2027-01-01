// What the shop signs say, by country. Eight to a street, in the order of the colours in cityShader.ts
import type { LngLat } from './geo'

export const WORDS: Record<string, readonly string[]> = {
  ja: ['喫茶', 'ラーメン', '居酒屋', '書店', '純喫茶', '自転車', 'カラオケ', '銭湯'],
  ko: ['커피', '분식', '호프', '서점', '노래방', '자전거', '사우나', '약국'],
  hans: ['咖啡', '面馆', '酒吧', '书店', '影院', '自行车', '酒店', '药店'],
  hant: ['咖啡', '麵館', '酒吧', '書店', '戲院', '單車', '旅館', '藥房'],
  us: ['COFFEE', 'DINER', 'BAR', 'BOOKS', 'PIZZA', 'BIKES', 'THEATER', 'HOTEL'],
  en: ['CAFÉ', 'BAKERY', 'PUB', 'BOOKS', 'CINEMA', 'CYCLES', 'TAKEAWAY', 'HOTEL'],
  fr: ['CAFÉ', 'BOULANGERIE', 'BAR', 'LIBRAIRIE', 'CINÉMA', 'VÉLOS', 'HÔTEL', 'PHARMACIE'],
  de: ['CAFÉ', 'BÄCKEREI', 'KNEIPE', 'BÜCHER', 'KINO', 'FAHRRÄDER', 'HOTEL', 'APOTHEKE'],
  it: ['CAFFÈ', 'TRATTORIA', 'BAR', 'LIBRERIA', 'GELATERIA', 'BICICLETTE', 'ALBERGO', 'FARMACIA'],
  es: ['CAFÉ', 'PANADERÍA', 'BAR', 'LIBRERÍA', 'CINE', 'BICICLETAS', 'HOTEL', 'FARMACIA'],
  pt: ['CAFÉ', 'PADARIA', 'BAR', 'LIVRARIA', 'CINEMA', 'BICICLETAS', 'HOTEL', 'FARMÁCIA'],
  nl: ['CAFÉ', 'BAKKERIJ', 'BAR', 'BOEKEN', 'BIOSCOOP', 'FIETSEN', 'HOTEL', 'APOTHEEK'],
  sv: ['KAFÉ', 'BAGERI', 'BAR', 'BÖCKER', 'BIO', 'CYKLAR', 'HOTELL', 'APOTEK'],
  da: ['CAFÉ', 'BAGERI', 'BAR', 'BØGER', 'BIOGRAF', 'CYKLER', 'HOTEL', 'APOTEK'],
  no: ['KAFÉ', 'BAKERI', 'BAR', 'BØKER', 'KINO', 'SYKLER', 'HOTELL', 'APOTEK'],
  fi: ['KAHVILA', 'LEIPOMO', 'BAARI', 'KIRJAT', 'ELOKUVAT', 'PYÖRÄT', 'HOTELLI', 'APTEEKKI'],
  pl: ['KAWIARNIA', 'PIEKARNIA', 'BAR', 'KSIĘGARNIA', 'KINO', 'ROWERY', 'HOTEL', 'APTEKA'],
  cs: ['KAVÁRNA', 'PEKÁRNA', 'PIVNICE', 'KNIHY', 'KINO', 'KOLA', 'HOTEL', 'LÉKÁRNA'],
  hu: ['KÁVÉZÓ', 'PÉKSÉG', 'SÖRÖZŐ', 'KÖNYVEK', 'MOZI', 'KERÉKPÁR', 'HOTEL', 'PATIKA'],
  ro: ['CAFENEA', 'BRUTĂRIE', 'BAR', 'LIBRĂRIE', 'CINEMA', 'BICICLETE', 'HOTEL', 'FARMACIE'],
  tr: ['KAHVE', 'FIRIN', 'LOKANTA', 'KİTAP', 'SİNEMA', 'BİSİKLET', 'OTEL', 'ECZANE'],
  el: ['ΚΑΦΕ', 'ΦΟΥΡΝΟΣ', 'ΤΑΒΕΡΝΑ', 'ΒΙΒΛΙΑ', 'ΣΙΝΕΜΑ', 'ΠΟΔΗΛΑΤΑ', 'ΞΕΝΟΔΟΧΕΙΟ', 'ΦΑΡΜΑΚΕΙΟ'],
  ru: ['КОФЕ', 'ПЕКАРНЯ', 'БАР', 'КНИГИ', 'КИНО', 'ВЕЛОСИПЕДЫ', 'ОТЕЛЬ', 'АПТЕКА'],
  uk: ['КАВА', 'ПЕКАРНЯ', 'БАР', 'КНИГИ', 'КІНО', 'ВЕЛОСИПЕДИ', 'ГОТЕЛЬ', 'АПТЕКА'],
  vi: ['CÀ PHÊ', 'PHỞ', 'BIA HƠI', 'NHÀ SÁCH', 'KARAOKE', 'XE ĐẠP', 'KHÁCH SẠN', 'NHÀ THUỐC'],
  th: ['กาแฟ', 'ก๋วยเตี๋ยว', 'บาร์', 'หนังสือ', 'คาราโอเกะ', 'จักรยาน', 'โรงแรม', 'ร้านยา'],
  id: ['KOPI', 'WARUNG', 'BAKSO', 'TOKO BUKU', 'KARAOKE', 'SEPEDA', 'HOTEL', 'APOTEK'],
  ms: ['KOPI', 'RESTORAN', 'ROTI', 'KEDAI BUKU', 'KARAOKE', 'BASIKAL', 'HOTEL', 'FARMASI'],
  hi: ['चाय', 'मिठाई', 'ढाबा', 'किताबें', 'सिनेमा', 'साइकिल', 'होटल', 'दवाइयाँ'],
  ar: ['قهوة', 'مخبز', 'مطعم', 'كتب', 'سينما', 'دراجات', 'فندق', 'صيدلية'],
  he: ['קפה', 'מאפייה', 'מסעדה', 'ספרים', 'קולנוע', 'אופניים', 'מלון', 'בית מרקחת'],
  /** Understood about anywhere */
  any: ['CAFE', 'PIZZA', 'BAR', 'KEBAB', 'CINEMA', 'SPORT', 'HOTEL', 'TAXI'],
}

/** ISO 3166-1. Two languages take turns on the street */
const SPOKEN: Record<string, string> = {
  ja: 'JP', ko: 'KR KP', hans: 'CN', hant: 'TW HK MO', us: 'US PR',
  en: 'GB IE AU NZ ZA JM IM JE GG GI MT', fr: 'FR MC RE GP MQ GF NC PF SN CI', de: 'DE AT LI', it: 'IT SM VA',
  es: 'ES AD MX AR CL CO PE UY PY BO EC VE CR PA GT HN SV NI CU DO', pt: 'PT BR AO MZ CV', nl: 'NL SR CW AW', sv: 'SE', da: 'DK', no: 'NO', fi: 'FI',
  pl: 'PL', cs: 'CZ', hu: 'HU', ro: 'RO MD', tr: 'TR', el: 'GR', ru: 'RU BY', uk: 'UA', vi: 'VN', th: 'TH', id: 'ID',
  ar: 'SA AE QA BH KW OM JO EG IQ SY YE LY', he: 'IL',
  'nl fr': 'BE', 'de fr': 'CH LU', 'us fr': 'CA', 'en hans': 'SG', 'ms en': 'MY BN', 'en hi': 'IN', 'el tr': 'CY', 'ar fr': 'MA DZ TN LB',
}
const BY_COUNTRY = new Map(Object.entries(SPOKEN).flatMap(([tongues, countries]) => countries.split(' ').map((c) => [c, tongues.split(' ')] as const)))

export function wordsFor(country: string | null | undefined): readonly string[] {
  const [first, second] = BY_COUNTRY.get(country ?? '') ?? ['any']
  const words = WORDS[first!]!
  return second ? words.map((w, i) => (i % 2 ? WORDS[second]![i]! : w)) : words
}

/** The country a place is in, worked out here from OpenStreetMap's borders. Half a megabyte, so only once it's wanted */
export async function countryAt(at: LngLat): Promise<string | null> {
  const { iso1A2Code } = await import('@rapideditor/country-coder')
  // Hong Kong and the like by themselves
  return iso1A2Code(at, { level: 'territory' })
}
