import type { ReleaseChannel } from './types'

// Gate new experiments here. Keep released features independent of the channel.
export function featuresFor(channel: ReleaseChannel) {
  return { experimental: channel === 'beta' || channel === 'dev' }
}
