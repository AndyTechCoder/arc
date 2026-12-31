// Chromium and Electron use these same tokens. Ordered from the browser
// default to the most restrictive routing option.
export const rtcPolicies = [
  'default',
  'default_public_and_private_interfaces',
  'default_public_interface_only',
  'disable_non_proxied_udp',
] as const

export type RtcPolicy = (typeof rtcPolicies)[number]

export function isRtcPolicy(input: unknown): input is RtcPolicy {
  return rtcPolicies.some((policy) => policy === input)
}

export const rtcPolicyLabels: Record<RtcPolicy, string> = {
  default: 'Browser default',
  default_public_and_private_interfaces: 'Default route only',
  default_public_interface_only: 'Public interface only',
  disable_non_proxied_udp: 'Block unproxied UDP',
}
