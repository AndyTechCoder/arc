// Standard web handlers are separate from the small set of native app
// links. A web+ scheme never authorizes a Launch Services handoff.
const schemes = new Set([
  'bitcoin',
  'ftp',
  'ftps',
  'geo',
  'im',
  'irc',
  'ircs',
  'magnet',
  'mailto',
  'matrix',
  'mms',
  'news',
  'nntp',
  'openpgp4fpr',
  'sftp',
  'sip',
  'sms',
  'smsto',
  'ssh',
  'tel',
  'urn',
  'webcal',
  'wtai',
  'xmpp',
])

export function handlerScheme(scheme: string) {
  return typeof scheme === 'string' && (schemes.has(scheme) || /^web\+[a-z]{1,60}$/.test(scheme))
}
