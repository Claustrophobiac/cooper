import { ElectronBlocker, Request } from '@ghostery/adblocker-electron'

function isolateScriptlet(script: string): string {
  if (script.startsWith('(() => {\n') && script.endsWith('\n})()')) return script
  return `(() => {\n${script}\n})()`
}

export class YouTubeSafeBlocker extends ElectronBlocker {
  override getCosmeticsFilters(options: Parameters<ElectronBlocker['getCosmeticsFilters']>[0]) {
    const result = super.getCosmeticsFilters(options)
    if (!result.scripts.length) return result

    // Electron evaluates each script in the same page. Filters across sites
    // (e.g. YouTube's JSONPath, Pinterest's proxyApplyFn) repeat top-level
    // helpers, so keep declarations local while retaining page access.
    return { ...result, scripts: result.scripts.map(isolateScriptlet) }
  }
}

/**
 * Combines multiple cosmetic scriptlets into a single `executeJavaScript`
 * payload while preserving per-scriptlet error and function-scope isolation.
 */
export function bundleInjectedScripts(scripts: readonly string[]): string {
  if (scripts.length === 0) return ''
  return scripts.map(script => `try {\n${isolateScriptlet(script)}\n} catch {}`).join('\n')
}

/**
 * Returns true only when `blocker` has DOM-based generic cosmetic hiding active
 * for `url`. Sites with `$generichide` (such as YouTube and GitHub) return
 * false, letting Cooper skip full-DOM scans and MutationObserver completely.
 */
export function blockerAllowsGenericHides(blocker: ElectronBlocker, url: string): boolean {
  if (!blocker.config.enableMutationObserver || !blocker.config.loadCosmeticFilters) return false
  try {
    const req = Request.fromRawDetails({ url, type: 'main_frame' })
    const { allowGenericHides } = blocker.matchCosmeticFilters({
      url,
      hostname: req.hostname || '',
      domain: req.domain || '',
      getRulesFromDOM: false,
      getRulesFromHostname: false,
      getInjectionRules: false,
      getExtendedRules: false
    })
    return Boolean(allowGenericHides)
  } catch {
    return false
  }
}
