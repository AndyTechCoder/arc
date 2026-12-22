// The page's real HTTP policy still governs whether it may show modal UI.
// Each enforcing CSP is applied independently. Only the first sandbox
// directive within a single policy takes effect.
export function permitsPrompt(headers: Record<string, string[]> | undefined) {
  for (const [header, values] of Object.entries(headers ?? {})) {
    if (header.toLowerCase() !== 'content-security-policy') continue
    for (const value of values)
      for (const policy of value.split(',')) {
        for (const directive of policy.split(';')) {
          const [name, ...tokens] = directive.trim().toLowerCase().split(/\s+/)
          if (name !== 'sandbox') continue
          if (!tokens.includes('allow-modals')) return false
          break
        }
      }
  }
  return true
}
