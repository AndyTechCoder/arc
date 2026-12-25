export interface CertificateInfo {
  subject: string
  issuer: string
  from: number
  until: number
}

const unreachable = 'This site can’t be reached'
const broken = 'This page isn’t working'
const protocol = 'This site can’t provide a secure connection'

type Help = 'network' | 'dns' | 'proxy' | 'secure' | 'cookies' | 'extensions' | 'offline' | 'certificate'
export interface FailureNotice {
  title: string
  message: string
  help?: Help
}

// $host is rendered separately with bidirectional isolation. An error
// page should never repeat a URL's path, search or fragment in its copy.
const problems: Record<number, FailureNotice | undefined> = {
  [-7]: { title: unreachable, message: '$host took too long to respond.', help: 'network' },
  [-20]: {
    title: '$host is blocked',
    message: 'This page has been blocked by an extension',
    help: 'extensions',
  },
  [-21]: {
    title: 'Your connection was interrupted',
    message: 'A network change was detected.',
    help: 'network',
  },
  [-22]: { title: '$host is blocked', message: 'Your organization doesn’t allow you to view this site' },
  [-27]: {
    title: 'This page is blocked',
    message: 'This content is blocked. Contact the site owner to fix the issue.',
  },
  [-100]: { title: unreachable, message: '$host unexpectedly closed the connection.', help: 'network' },
  [-101]: { title: unreachable, message: 'The connection was reset.', help: 'network' },
  [-102]: { title: unreachable, message: '$host refused to connect.', help: 'network' },
  [-105]: { title: unreachable, message: 'Check if there is a typo in $host.', help: 'dns' },
  [-106]: { title: 'No internet', message: '', help: 'offline' },
  [-107]: { title: protocol, message: '$host sent an invalid response.', help: 'secure' },
  [-109]: { title: unreachable, message: '$host is unreachable.', help: 'network' },
  [-110]: {
    title: protocol,
    message: '$host didn’t accept your login certificate, or one may not have been provided.',
  },
  [-111]: {
    title: unreachable,
    message: 'There is something wrong with the proxy server, or the address is incorrect.',
    help: 'proxy',
  },
  [-113]: { title: protocol, message: '$host uses an unsupported protocol.', help: 'secure' },
  [-117]: { title: protocol, message: 'There was a problem using your login certificate.' },
  [-118]: { title: unreachable, message: '$host took too long to respond.', help: 'network' },
  [-130]: {
    title: unreachable,
    message: 'There is something wrong with the proxy server, or the address is incorrect.',
    help: 'proxy',
  },
  [-137]: { title: unreachable, message: '$host’s server IP address could not be found.', help: 'dns' },
  [-138]: {
    title: 'Your Internet access is blocked',
    message: 'Firewall or antivirus software may have blocked the connection.',
    help: 'network',
  },
  [-310]: { title: broken, message: '$host redirected you too many times.', help: 'cookies' },
  [-312]: { title: unreachable, message: 'Check the port number in the address for $host.' },
  [-320]: { title: broken, message: '$host sent an invalid response.' },
  [-324]: { title: broken, message: '$host didn’t send any data.' },
  [-400]: {
    title: 'This site can’t be loaded from the cache',
    message: 'Press the reload button to resubmit the data needed to load the page.',
  },
  [-803]: { title: unreachable, message: '$host’s server IP address could not be found.', help: 'dns' },
}

export function networkFailure(code: number, reason: string): FailureNotice {
  if ((code <= -200 && code >= -299) || /^ERR_(?:SSL_PINNED_KEY_NOT_IN_CERT_CHAIN|CERT_)/.test(reason)) {
    return {
      title: 'Your connection is not private',
      message:
        'Attackers might be trying to steal your information from $host (for example, passwords, messages, or credit cards).',
      help: 'certificate',
    }
  }
  if (problems[code]) return problems[code]
  if (reason.startsWith('ERR_SSL_'))
    return { title: protocol, message: 'The secure connection to $host failed.', help: 'secure' }
  if (reason.startsWith('ERR_DNS_'))
    return { title: unreachable, message: '$host’s server IP address could not be found.', help: 'dns' }
  return {
    title: unreachable,
    message:
      'The webpage at $host might be temporarily down or it may have moved permanently to a new web address.',
  }
}

export function certificateExplanation(reason: string) {
  switch (reason) {
    case 'ERR_CERT_COMMON_NAME_INVALID':
      return 'The certificate belongs to a different address.'
    case 'ERR_CERT_DATE_INVALID':
      return 'The certificate is outside its validity period. Check your computer’s date and time.'
    case 'ERR_CERT_REVOKED':
      return 'The issuer has revoked this certificate.'
    case 'ERR_CERT_AUTHORITY_INVALID':
      return 'The certificate was issued by an authority your browser doesn’t trust.'
    default:
      return 'The certificate for this site could not be verified.'
  }
}

// Failures that can mean an ordinary HTTP server did not speak HTTPS.
// Never offer an HTTP alternative to a certificate, policy or DNS error.
const noSecureService = new Set([-7, -100, -101, -102, -103, -104, -107, -118, -324])
export function mayLackHTTPS(error: number) {
  return noSecureService.has(error)
}
