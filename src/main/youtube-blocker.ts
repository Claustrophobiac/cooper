import { ElectronBlocker } from '@ghostery/adblocker-electron'

export class YouTubeSafeBlocker extends ElectronBlocker {
  override getCosmeticsFilters(options: Parameters<ElectronBlocker['getCosmeticsFilters']>[0]) {
    const result = super.getCosmeticsFilters(options)
    if (options.domain !== 'youtube.com' || !result.scripts.length) return result

    // Electron evaluates each script in the same page. YouTube filters repeat
    // helpers like JSONPath, so keep declarations local while retaining page access.
    return { ...result, scripts: result.scripts.map(script => `(() => {\n${script}\n})()`) }
  }
}
