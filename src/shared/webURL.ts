export function webURL(text: string): URL | null {
  if (!/^https?:\/\//i.test(text)) return null
  const url = URL.parse(text)
  return url && !url.username && !url.password && ['http:', 'https:'].includes(url.protocol) ? url : null
}
