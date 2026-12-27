import type { AuthenticationResponseDetails, AuthInfo } from 'electron'
import { secureWebOrigin, webURL } from '../shared/urls'

// Electron 45's login_handler.cc includes isMainFrame, although it isn't
// declared in AuthenticationResponseDetails. Fail closed if it is absent.
// isRequestForNavigation alone also matches iframes.
type Response = AuthenticationResponseDetails & { isMainFrame?: boolean }

export function challengeOrigin(target: string | undefined, response: Response, info: AuthInfo) {
  if (
    !target ||
    response.isRequestForNavigation !== true ||
    response.isMainFrame !== true ||
    info.isProxy !== false ||
    !['basic', 'digest'].includes(info.scheme.toLowerCase())
  )
    return
  const url = webURL(response.url)
  const navigation = webURL(target)
  if (!url || !navigation) return
  navigation.hash = ''
  url.hash = ''
  if (
    navigation.href !== url.href ||
    Number(url.port || (url.protocol === 'https:' ? 443 : 80)) !== info.port ||
    (url.hostname !== info.host && url.hostname !== '[' + info.host + ']')
  )
    return
  // Only present the canonical ASCII origin. Never display realm strings,
  // query parameters, redirect sources or response text in trusted UI.
  return secureWebOrigin(url.href)
}

export type SignIn = { username: string; password: string }
export function signInValues(username: unknown, password: unknown): SignIn | undefined {
  if (
    typeof username === 'string' &&
    typeof password === 'string' &&
    username.length <= 2048 &&
    password.length <= 4096 &&
    !/[\r\n\0:]/.test(username) &&
    !/[\r\n\0]/.test(password)
  )
    return { username, password }
  return
}
