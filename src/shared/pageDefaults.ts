import type { Profile } from './types'

// Only ASCII-compatible, stateless HTML fallbacks. Leave detection, headers,
// BOMs and declarations to Blink. Never inject a charset into the response.
export const fallbackEncodings = [
  'utf-8',
  'windows-1252',
  'windows-1250',
  'windows-1251',
  'windows-1253',
  'windows-1254',
  'windows-1255',
  'windows-1256',
  'windows-1257',
  'windows-1258',
  'windows-874',
  'big5',
  'gbk',
  'gb18030',
  'shift_jis',
  'euc-jp',
  'euc-kr',
  'ibm866',
  'koi8-r',
  'koi8-u',
  'macintosh',
  'x-mac-cyrillic',
  'iso-8859-2',
  'iso-8859-3',
  'iso-8859-4',
  'iso-8859-5',
  'iso-8859-6',
  'iso-8859-7',
  'iso-8859-8',
  'iso-8859-8-i',
  'iso-8859-10',
  'iso-8859-13',
  'iso-8859-14',
  'iso-8859-15',
  'iso-8859-16',
] as const
export type FallbackEncoding = (typeof fallbackEncodings)[number]

export function fallbackEncoding(label: unknown): FallbackEncoding | undefined {
  if (typeof label !== 'string' || label.length > 64 || !/^ *[a-zA-Z0-9._:-]+ *$/.test(label)) return
  try {
    const name = new TextDecoder(label.trim()).encoding
    return fallbackEncodings.find((encoding) => encoding === name)
  } catch {
    return
  }
}

// Recheck workspace data at the process boundary. Omit unset preferences so
// the runtime can keep its own defaults, including platform GPU restrictions.
export function documentDefaults(
  profile: Pick<Profile, 'defaultEncoding' | 'disableWebGL'> | undefined,
) {
  const defaultEncoding = fallbackEncoding(profile?.defaultEncoding)
  return {
    ...(defaultEncoding && { defaultEncoding }),
    ...(profile?.disableWebGL === true && { webgl: false }),
  }
}
