import type { Requests } from '../../shared/bridge'
import { get, isMac, request } from '../store'
export function pulse(pattern: Requests['feedback'][0]) {
  if (isMac() && (pattern === 'createSpace' || get().data.settings.haptics))
    void request('feedback', pattern)
}
