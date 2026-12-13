import { memo, useEffect, useState } from 'react'
import { siteLabel } from '../../shared/url'

export const Favicon = memo(function Favicon({
  src,
  url,
  loading,
  lettersOnly = false
}: {
  src: string | null
  url: string
  loading: boolean
  lettersOnly?: boolean
}) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  const showImg = !lettersOnly && !!src && !broken
  return (
    <span className="favicon" data-loading={loading || undefined} aria-hidden>
      {showImg ? <img src={src!} alt="" onError={() => setBroken(true)} /> : <span>{(siteLabel(url) || '?').slice(0, 1).toUpperCase()}</span>}
    </span>
  )
})
