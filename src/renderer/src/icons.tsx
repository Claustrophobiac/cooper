// Cooper · 2px & solid · https://app.paper.design/file/01M9QV8NF8FJTEF26MY514T12K/Pa2/a2OY
// Includes artwork adapted from Tabler Icons (see icons.LICENSE).
import type { ReactNode, SVGProps } from 'react'
import { keyPath, minusPath, plusPath } from '../../shared/iconPaths'

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children' | 'stroke' | 'strokeWidth'> & {
  size?: number | string
}

function icon(geometry: ReactNode) {
  return function CooperIcon({ size = 24, ...props }: IconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        {geometry}
      </svg>
    )
  }
}

export type Icon = ReturnType<typeof icon>

export const IconArrowLeft = icon(
  <path d="M20 12H4.1M10 6l-5 5q-1 1 0 2l5 5" />
)

export const IconArrowRight = icon(
  <path d="M4 12h15.9M14 6l5 5q1 1 0 2l-5 5" />
)

export const IconChevronUp = icon(
  <path d="M6 14.5l4.6-4.6q1.4-1.4 2.8 0l4.6 4.6" />
)

export const IconChevronDown = icon(
  <path d="M6 9.5l4.6 4.6q1.4 1.4 2.8 0L18 9.5" />
)

export const IconChevronLeft = icon(
  <path d="M14.5 6l-4.6 4.6q-1.4 1.4 0 2.8l4.6 4.6" />
)

export const IconChevronRight = icon(
  <path d="M9.5 6l4.6 4.6q1.4 1.4 0 2.8L9.5 18" />
)

export const IconArrowUpRight = icon(
  <path d="M6 18 17.2 6.8M9 6h6q3 0 3 3v6" />
)

export const IconArrowBigDown = icon(
  <path d="M11 3.25H13C14.55 3.25 15.25 3.95 15.25 5.5V10.5H18.75C20.35 10.5 20.9 11.85 19.75 13L13.6 19.15Q12 20.75 10.4 19.15L4.25 13C3.1 11.85 3.65 10.5 5.25 10.5H8.75V5.5C8.75 3.95 9.45 3.25 11 3.25Z" />
)

export const IconCircleArrowLeft = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M16 12H8m3-3.3L8.4 11.3q-.7.7 0 1.4l2.6 2.6" />
  </>
)

export const IconCircleArrowRight = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12h8m-3-3.3 2.6 2.6q.7.7 0 1.4L13 15.3" />
  </>
)

export const IconCircleArrowDown = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v8m-3.3-3 2.6 2.6q.7.7 1.4 0l2.6-2.6" />
  </>
)

export const IconArrowBackUp = icon(
  <path d="M8.5 4.5 4 9q-1 1 0 2l4.5 4.5M4 10h11a5 5 0 0 1 0 10h-2" />
)

export const IconArrowForwardUp = icon(
  <path d="M15.5 4.5 20 9q1 1 0 2l-4.5 4.5M20 10H9a5 5 0 0 0 0 10h2" />
)

export const IconCornerDownLeft = icon(
  <path d="M20 5v5q0 4-4 4H4m5-5-4 4q-1 1 0 2l4 4" />
)

export const IconExternalLink = icon(
  <path d="M10 4H9q-5.5 0-5.5 5.5V15q0 5.5 5.5 5.5h5.5q5.5 0 5.5-5.5v-1M11 13l9-9m-6-.5h4q2.5 0 2.5 2.5v4" />
)

export const IconLink = icon(
  <>
    <path d="M9 15l6 -6" />
    <path d="M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464" />
    <path d="M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463" />
  </>
)

export const IconHome = icon(
  <path d="M3 12q0-3 2.5-5l3-2.5q3.5-3 7 0l3 2.5Q21 9 21 12v4q0 5-5 5H8q-5 0-5-5ZM9.5 16h5" />
)

export const IconSearch = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
  </>
)

export const IconCompass = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.1 15.1l2.1-4.4q.2-.35.6-.55l4.3-2.05q1.45-.7.8.8l-2.1 4.4q-.2.35-.6.55l-4.3 2.05q-1.45.7-.8-.8Z" />
  </>
)

export const IconWorld = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M3.5 12h17M12 3c-5 3.5-5 14.5 0 18 5-3.5 5-14.5 0-18Z" />
  </>
)

export const IconGlobe = icon(
  <>
    <path d="M7 9a4 4 0 1 0 8 0a4 4 0 0 0 -8 0" />
    <path d="M5.75 15a8.015 8.015 0 1 0 9.25 -13" />
    <path d="M11 17v4" />
    <path d="M7 21h8" />
  </>
)

export const IconHistory = icon(
  <>
    <path d="M12 8l0 4l2 2" />
    <path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5" />
  </>
)

export const IconClock = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 6.8v4.6q0 .7-.55 1.15L8.6 15" />
  </>
)

export const IconRoute = icon(
  <>
    <path d="M3 19a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" />
    <path d="M19 7a2 2 0 1 0 0 -4a2 2 0 0 0 0 4" />
    <path d="M11 19h5.5a3.5 3.5 0 0 0 0 -7h-8a3.5 3.5 0 0 1 0 -7h4.5" />
  </>
)

export const IconRefresh = icon(
  <>
    <path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4" />
    <path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />
  </>
)

export const IconReload = icon(
  <path d="M20 10a8.2 8.2 0 1 0-.9 6M14 10h3q3 0 3-3V4" />
)

export const IconRestore = icon(
  <>
    <path d="M3.06 13a9 9 0 1 0 .49 -4.087" />
    <path d="M3 4.001v5h5" />
    <path d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
  </>
)

export const IconRotateClockwise = icon(
  <path d="M4.05 11a8 8 0 1 1 .5 4m-.5 5v-5h5" />
)

export const IconReset = IconArrowBackUp

export const IconZoomIn = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
    <path d="M7.4 10.6h6.4M10.6 7.4v6.4" />
  </>
)

export const IconZoomOut = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
    <path d="M7.4 10.6h6.4" />
  </>
)

export const IconZoomScan = icon(
  <>
    <path d="M3.5 9Q3.5 3.5 9 3.5m6 0q5.5 0 5.5 5.5m0 6q0 5.5-5.5 5.5m-6 0q-5.5 0-5.5-5.5" />
    <circle cx="11" cy="11" r="3.3" />
    <path d="M13.5 13.5 16 16" />
  </>
)

export const IconAppWindow = icon(
  <>
    <path d="M7,4H17c3.02,0,4.5,1.48,4.5,4.5V15.5c0,3.02,-1.48,4.5,-4.5,4.5H7c-3.02,0,-4.5,-1.48,-4.5,-4.5V8.5c0,-3.02,1.48,-4.5,4.5,-4.5Z" />
    <path d="M3 9h18M6.5 6.6h.1M9.5 6.6h.1" />
  </>
)

export const IconWindow = icon(
  <>
    <path d="M7,4H17c3.02,0,4.5,1.48,4.5,4.5V15.5c0,3.02,-1.48,4.5,-4.5,4.5H7c-3.02,0,-4.5,-1.48,-4.5,-4.5V8.5c0,-3.02,1.48,-4.5,4.5,-4.5Z" />
    <path d="M3 9.5h18" />
  </>
)

export const IconLayoutGrid = icon(
  <>
    <circle cx="7" cy="7" r="3.5" />
    <circle cx="17" cy="7" r="3.5" />
    <circle cx="7" cy="17" r="3.5" />
    <path d="M15.7,13.5H18.3c1.47,0,2.2,0.73,2.2,2.2V18.3c0,1.47,-0.73,2.2,-2.2,2.2H15.7c-1.47,0,-2.2,-0.73,-2.2,-2.2V15.7c0,-1.47,0.73,-2.2,2.2,-2.2Z" />
  </>
)

export const IconLayoutSidebar = icon(
  <path d="M7 4H17C20.02 4 21.5 5.48 21.5 8.5V15.5C21.5 18.52 20.02 20 17 20H7C3.98 20 2.5 18.52 2.5 15.5V8.5C2.5 5.48 3.98 4 7 4ZM9 4.5V19.5" />
)

export const IconBoxMultiple = icon(
  <>
    <path d="M11.5,2.5H17.5c2.68,0,4,1.32,4,4V12.5c0,2.68,-1.32,4,-4,4H11.5c-2.68,0,-4,-1.32,-4,-4V6.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M16 19.5q-1 2-4 2H7q-4.5 0-4.5-4.5v-5q0-3 2-4" />
  </>
)

export const IconArrowsMaximize = icon(
  <>
    <path d="M16 4l4 0l0 4" />
    <path d="M14 10l6 -6" />
    <path d="M8 20l-4 0l0 -4" />
    <path d="M4 20l6 -6" />
    <path d="M16 20l4 0l0 -4" />
    <path d="M14 14l6 6" />
    <path d="M8 4l-4 0l0 4" />
    <path d="M4 4l6 6" />
  </>
)

export const IconMaximize = icon(
  <path d="M3.5 9Q3.5 3.5 9 3.5m6 0q5.5 0 5.5 5.5m0 6q0 5.5-5.5 5.5m-6 0q-5.5 0-5.5-5.5" />
)

export const IconMinimize = icon(
  <path d={minusPath} />
)

export const IconMaximizeWindow = icon(
  <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />
)

export const IconRestoreWindow = icon(
  <>
    <path d="M6.5,7.5H13c2.35,0,3.5,1.15,3.5,3.5V17.5c0,2.35,-1.15,3.5,-3.5,3.5H6.5c-2.35,0,-3.5,-1.15,-3.5,-3.5V11c0,-2.35,1.15,-3.5,3.5,-3.5Z" />
    <path d="M8 4.5Q9 3 12 3h4q5 0 5 5v4q0 3-1.5 4" />
  </>
)

export const IconCloseWindow = icon(
  <path d="M5.5 5.5l13 13m0-13-13 13" />
)

export const IconMenu2 = icon(
  <path d="M3 5.5h18M3 12h18M3 18.5h18" />
)

export const IconDots = icon(
  <>
    <circle cx="5" cy="12" r="1.25" />
    <circle cx="12" cy="12" r="1.25" />
    <circle cx="19" cy="12" r="1.25" />
  </>
)

export const IconSelect = icon(
  <>
    <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M8.5 10.5l2.5 2.6q1 1 2 0l2.5-2.6" />
  </>
)

export const IconFolder = icon(
  <path d="M2.5 14V9c0-3.8 1.2-5.2 5-5.2h.8c3.3 0 3.1 2.4 6.2 2.4H17c3.2 0 4.5 1.4 4.5 4.6v4.4c0 3.6-1.4 5-5 5h-9c-3.6 0-5-1.4-5-5V14ZM3 10.8h13" />
)

export const IconFolderOpen = icon(
  <path d="M3.4 18 2 8.7C1.5 5.5 3 4 6.2 4H8c3 0 2.8 2.3 6 2.3h2.5c2.7 0 3.7 1.2 3.7 3.7M3.4 17.6l2-5C6 11 6.8 10 9 10h11c2 0 2.7 1.2 2.1 3l-1.7 4.6c-.7 2-1.8 2.7-4.1 2.7H6.5c-2.5 0-3.7-1-3.1-2.7Z" />
)

export const IconAddToFolder = icon(
  <path d="M2.5 14V9c0-3.8 1.2-5.2 5-5.2h.8c3.3 0 3.1 2.4 6.2 2.4H17c3.2 0 4.5 1.4 4.5 4.6V11M2.5 14v1q0 5 5 5h3M3 10.8h10M14 17.5h8M18 13.5v8" />
)

export const IconRemoveFromFolder = icon(
  <path d="M2.5 14V9c0-3.8 1.2-5.2 5-5.2h.8c3.3 0 3.1 2.4 6.2 2.4H17c3.2 0 4.5 1.4 4.5 4.6V11M2.5 14v1q0 5 5 5h3M3 10.8h10M15.2 14.7l5.6 5.6M20.8 14.7l-5.6 5.6" />
)

export const IconStack = icon(
  <path d="M4 9q-2.6-1.3 0-2.6l6-3q2-1 4 0l6 3q2.6 1.3 0 2.6l-6 3q-2 1-4 0ZM3 12.5l7 3.5q2 1 4 0l7-3.5M3 17l7 3.5q2 1 4 0l7-3.5" />
)

export const IconStack2 = icon(
  <path d="M4 10q-2.6-1.5 0-3l6-3.5q2-1.1 4 0L20 7q2.6 1.5 0 3l-6 3.5q-2 1.1-4 0ZM3 15.5l7 4q2 1.1 4 0l7-4" />
)

export const IconAddToSpace = icon(
  <path d="M4 9q-2.6-1.3 0-2.6l6-3q2-1 4 0l6 3q2.6 1.3 0 2.6l-6 3q-2 1-4 0ZM3 12.5l7 3.5M3 17l7 3.5M14 17.5h8M18 13.5v8" />
)

export const IconRemoveFromSpace = icon(
  <path d="M4 9q-2.6-1.3 0-2.6l6-3q2-1 4 0l6 3q2.6 1.3 0 2.6l-6 3q-2 1-4 0ZM3 12.5l7 3.5M3 17l7 3.5M15.2 14.7l5.6 5.6M20.8 14.7l-5.6 5.6" />
)

export const IconPath = icon(
  <path d="M20 3H7Q4 3 4 6V15q0 4 4 4h12M4 6q0 4 4 4h1M13 10h.1M16.5 10h.1M20 10h.1" />
)

export const IconBinaryTree = icon(
  <>
    <circle cx="12" cy="5.5" r="2.9" />
    <circle cx="5.8" cy="18.5" r="2.9" />
    <circle cx="18.2" cy="18.5" r="2.9" />
    <path d="M12 8.4v1q0 2.6-3 2.6t-3.2 3.6M12 9.4q0 2.6 3 2.6t3.2 3.6" />
  </>
)

export const IconGitBranch = icon(
  <>
    <circle cx="6.5" cy="5.5" r="2.8" />
    <circle cx="6.5" cy="18.5" r="2.8" />
    <circle cx="17.5" cy="5.5" r="2.8" />
    <path d="M6.5 8.3v7.4M6.5 15q1-3 5.5-3t5.5-3.7" />
  </>
)

export const IconBranch = IconGitBranch

export const IconPin = icon(
  <path d="M3 21l6-6M6 11q-1-1.2.6-1.6l2.7-.7 4.3-4.3Q15 3 16.4 4.4l3.2 3.2q1.4 1.4 0 2.8l-4.3 4.3-.7 2.7q-.4 1.6-1.6.6Z" />
)

export const IconPinned = icon(
  <>
    <path d="M9 4v6l-2 4v2h10v-2l-2 -4v-6" />
    <path d="M12 16l0 5" />
    <path d="M8 4l8 0" />
  </>
)

export const IconPinnedOff = icon(
  <>
    <path d="M9 4v1" />
    <path d="M9 9v1l-2 4v2h9" />
    <path d="M16 12l-1 -2v-6" />
    <path d="M12 16v5" />
    <path d="M8 4h8" />
    <path d="M3 3l18 18" />
  </>
)

export const IconBookmark = icon(
  <path d="M5 8q0-5 5-5h4q5 0 5 5v10.5q0 3.8-3 1.8l-2.3-1.6q-1.7-1.2-3.4 0L8 20.3q-3 2-3-1.8Z" />
)

export const IconFileText = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M8 13h8M8 17h5" />
)

export const IconFileCheck = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M8.5 15l2.4 2.4 4.7-5" />
)

export const IconFileX = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M9.5 12.5l5 5m0-5-5 5" />
)

export const IconFileArrowRight = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M8.5 15h7m-3-3 3 3-3 3" />
)

export const IconFileImport = icon(
  <path d="M10 21.5H9q-5 0-5-5.5V8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5v1M13 3v3.5q0 3 3 3h3M13 17h9m-5-4-3.4 3.4q-.6.6 0 1.2L17 21" />
)

export const IconFileExport = icon(
  <path d="M10 21.5H9q-5 0-5-5.5V8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5v1M13 3v3.5q0 3 3 3h3M13 17h9m-4-4 3.4 3.4q.6.6 0 1.2L18 21" />
)

export const IconFileDownload = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M12 11v7m-3-3 3 3 3-3" />
)

export const IconDownload = icon(
  <path d="M12 3v11m-4.5-4 3.3 3.4q1.2 1.2 2.4 0l3.3-3.4M3.5 15.5q0 5 5 5h7q5 0 5-5" />
)

export const IconDeviceFloppy = icon(
  <>
    <path d="M8 3h5q2 0 3.5 1.5l3 3Q21 9 21 11v5q0 5-5 5H8q-5 0-5-5V8q0-5 5-5ZM8 3v3q0 2.5 2.5 2.5H14" />
    <circle cx="12" cy="15" r="2.6" />
  </>
)

export const IconPrinter = icon(
  <>
    <path d="M9,14H15c1.68,0,2.5,0.82,2.5,2.5V18.5c0,1.68,-0.82,2.5,-2.5,2.5H9c-1.68,0,-2.5,-0.82,-2.5,-2.5V16.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M6.5 17q-4 0-4-4.5T7 8h10q4.5 0 4.5 4.5T17.5 17M7 8V6q0-3.5 3.5-3.5h3Q17 2.5 17 6v2M17 11h.1" />
  </>
)

export const IconClipboard = icon(
  <>
    <path d="M10.5,2.5H13.5c1.68,0,2.5,0.82,2.5,2.5V5c0,1.68,-0.82,2.5,-2.5,2.5H10.5c-1.68,0,-2.5,-0.82,-2.5,-2.5V5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M8 5q-4 0-4 5v6q0 5 5 5h6q5 0 5-5v-6q0-5-4-5M9 13h6" />
  </>
)

export const IconCopy = icon(
  <>
    <path d="M6.5,7.5H12.5c2.68,0,4,1.32,4,4V17.5c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V11.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M8 4.5q1-2 4-2h5q4.5 0 4.5 4.5v5q0 3-2 4" />
  </>
)

export const IconCut = icon(
  <>
    <path d="M3 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" />
    <path d="M3 17a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" />
    <path d="M8.6 8.6l10.4 10.4" />
    <path d="M8.6 15.4l10.4 -10.4" />
  </>
)

export const IconTrash = icon(
  <path d="M3.5 6.5h17M9 6q0-3.5 3-3.5T15 6M5 7l.8 10q.3 4 4.3 4h3.8q4 0 4.3-4L19 7M10 11v5m4-5v5" />
)

export const IconEdit = icon(
  <path d="M10 4H9c-4 0-5.5 1.5-5.5 5.5V15c0 4 1.5 5.5 5.5 5.5h5.5c4 0 5.5-1.5 5.5-5.5v-1M10 14.7l2.2-.5q.9-.2 1.55-.85l6.7-6.7a2.4 2.4 0 0 0-3.4-3.4l-6.7 6.7q-.65.65-.85 1.55L9 13.7q-.3 1.3 1 1Z" />
)

export const IconPencil = icon(
  <path d="M3.5 18.7l.5-2.5q.3-1.6 1.5-2.8l9.6-9.6a3.5 3.5 0 0 1 5 5l-9.6 9.6Q9.3 19.6 7.7 20l-2.5.5q-2.2.4-1.7-1.8ZM13 6l5 5" />
)

export const IconHighlight = icon(
  <>
    <path d="M3 19h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4" />
    <path d="M12.5 5.5l4 4" />
    <path d="M4.5 13.5l4 4" />
    <path d="M21 15v4h-8l4 -4l4 0" />
  </>
)

export const IconEraser = icon(
  <>
    <path d="M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3" />
    <path d="M18 13.3l-6.3 -6.3" />
  </>
)

export const IconClick = icon(
  <path d="M11.6 12.8q-.6-1.9 1.3-1.3l8 2.6q1.6.55.05 1.25l-3.3 1.4q-.7.3-1 1l-1.3 3.1q-.7 1.6-1.25-.05ZM10 5.7 9 2.5M5.7 10 2.5 9m4.4 6.1-2.5 2.5M15.1 7l2.5-2.5" />
)

export const IconKeyboard = icon(
  <>
    <path d="M6.5,5H17.5c2.68,0,4,1.32,4,4V15c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V9c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M6.5 9.5h.1m3.5 0h.1m3.5 0h.1m3.5 0h.1M6.5 14.5h.1M10 14.5h4m3.3 0h.1" />
  </>
)

export const IconCommand = icon(
  <path d="M7 9a2 2 0 1 1 2 -2v10a2 2 0 1 1 -2 -2h10a2 2 0 1 1 -2 2v-10a2 2 0 1 1 2 2h-10" />
)

export const IconAsterisk = icon(
  <path d="M12 3.5v17M4.64 7.75l14.72 8.5M4.64 16.25l14.72-8.5" />
)

export const IconPlus = icon(
  <path d={plusPath} />
)

export const IconMinus = IconMinimize

export const IconCheck = icon(
  <path d="M4 12.4l4.2 4.2q1.1 1.1 2.2 0L20 6.8" />
)

export const IconX = IconCloseWindow

export const IconCode = icon(
  <path d="M7 7l-4 4q-1 1 0 2l4 4m10-10 4 4q1 1 0 2l-4 4M14 4l-4 16" />
)

export const IconTerminal2 = icon(
  <>
    <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M7.8 9.3 9.9 11.4q.6.6 0 1.2l-2.1 2.1M13.5 15H17" />
  </>
)

export const IconZoomCode = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
    <path d="M9 8.5l-2 2.1 2 2.1m3-4.2 2 2.1-2 2.1" />
  </>
)

export const IconPlayerTrackPrev = icon(
  <path d="M20 7q0-4-3.5-1.8L9.1 10q-3 2 0 4l7.4 4.8Q20 21 20 17ZM4 4.5v15" />
)

export const IconRewindBackward10 = icon(
  <>
    <path d="M12.5 4.21A8.8 8.8 0 1 1 5.5 7.07" />
    <path d="M13 2.35Q13 1.05 11.9 1.88L9.6 3.65Q8.9 4.2 9.6 4.75L11.9 6.52Q13 7.35 13 6.05Z" fill="currentColor" stroke="none" />
    <path d="M7.7 11.2 9.3 10.1Q9.65 9.9 9.65 10.35V16" strokeWidth="1.65" />
    <ellipse cx="14.35" cy="13" rx="2.05" ry="3.05" strokeWidth="1.65" />
  </>
)

export const IconPlayerPlay = icon(
  <path d="M6 7.5q0-5 4.3-2.5l8 4.6q4.2 2.4 0 4.8l-8 4.6Q6 21.5 6 16.5Z" />
)

export const IconPlayerPause = icon(
  <>
    <path d="M7.5,4H7.5c1.68,0,2.5,0.82,2.5,2.5V17.5c0,1.68,-0.82,2.5,-2.5,2.5H7.5c-1.68,0,-2.5,-0.82,-2.5,-2.5V6.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M16.5,4H16.5c1.68,0,2.5,0.82,2.5,2.5V17.5c0,1.68,-0.82,2.5,-2.5,2.5H16.5c-1.68,0,-2.5,-0.82,-2.5,-2.5V6.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
  </>
)

export const IconRewindForward10 = icon(
  <>
    <path d="M11.5 4.21A8.8 8.8 0 1 0 18.5 7.07" />
    <path d="M11 2.35Q11 1.05 12.1 1.88L14.4 3.65Q15.1 4.2 14.4 4.75L12.1 6.52Q11 7.35 11 6.05Z" fill="currentColor" stroke="none" />
    <path d="M7.7 11.2 9.3 10.1Q9.65 9.9 9.65 10.35V16" strokeWidth="1.65" />
    <ellipse cx="14.35" cy="13" rx="2.05" ry="3.05" strokeWidth="1.65" />
  </>
)

export const IconPlayerTrackNext = icon(
  <path d="M4 7q0-4 3.5-1.8l7.4 4.8q3 2 0 4l-7.4 4.8Q4 21 4 17ZM20 4.5v15" />
)

export const IconRepeat = icon(
  <>
    <path d="M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3" />
    <path d="M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3" />
  </>
)

export const IconMusic = icon(
  <>
    <circle cx="6" cy="17" r="3.2" />
    <circle cx="17" cy="16" r="3.2" />
    <path d="M9.2 17V7q0-2.5 2.5-3l6-1q2.5-.4 2.5 2.1V16M9.2 9l11-2" />
  </>
)

export const IconVolume = icon(
  <path d="M7 8.5l3.4-3.3Q13 3 13 6.5v11q0 3.5-2.6 1.3L7 15.5H5.5Q2.7 15.5 2.7 12t2.8-3.5ZM16.5 9q2.5 3 0 6m3-9q5 6 0 12" />
)

export const IconVolumeOff = icon(
  <path d="M7 8.5l3.4-3.3Q13 3 13 6.5v11q0 3.5-2.6 1.3L7 15.5H5.5Q2.7 15.5 2.7 12t2.8-3.5ZM16.8 10l4.5 4.5m0-4.5-4.5 4.5" />
)

export const IconMute = IconVolumeOff

export const IconUnmute = icon(
  <path d="M7 8.5l3.4-3.3Q13 3 13 6.5v11q0 3.5-2.6 1.3L7 15.5H5.5Q2.7 15.5 2.7 12t2.8-3.5ZM17 8.5q4 3.5 0 7" />
)

export const IconVideo = icon(
  <>
    <path d="M6.5,5H11.5c2.68,0,4,1.32,4,4V15c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V9c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M15.5 10 19 7.5q2.5-1.7 2.5 1.5v6q0 3.2-2.5 1.5L15.5 14" />
  </>
)

export const IconPictureInPicture = icon(
  <>
    <path d="M7,4H17c3.02,0,4.5,1.48,4.5,4.5V15.5c0,3.02,-1.48,4.5,-4.5,4.5H7c-3.02,0,-4.5,-1.48,-4.5,-4.5V8.5c0,-3.02,1.48,-4.5,4.5,-4.5Z" />
    <path d="M13.7,11H16.4c1.34,0,2,0.66,2,2V15c0,1.34,-0.66,2,-2,2H13.7c-1.34,0,-2,-0.66,-2,-2V13c0,-1.34,0.66,-2,2,-2Z" />
  </>
)

export const IconPictureInPictureOff = icon(
  <path d="M8 18H6.5q-4 0-4-4V7.5q0-4 4-4h9q4 0 4 4V8M6.5 11V7.5H10M6.5 7.5l3.2 3.2M14 12h4.5q3 0 3 3v2.5q0 3-3 3H14q-3 0-3-3V15q0-3 3-3Z" />
)

export const IconPhoto = icon(
  <>
    <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />
    <circle cx="15.5" cy="8.7" r="1.35" />
    <path d="M4 16.5l4.5-4.3q1.8-1.7 3.6 0l7 6.7" />
  </>
)

export const IconSettings = icon(
  <>
    <path d="M12 2.4c2.7 0 2.2 2.8 4.7 2.8 1.7 0 2.5.1 3.5 1.9 1.4 2.4-.9 3-.9 4.9s2.3 2.5.9 4.9c-1 1.8-1.8 1.9-3.5 1.9-2.5 0-2 2.8-4.7 2.8s-2.2-2.8-4.7-2.8c-1.7 0-2.5-.1-3.5-1.9-1.4-2.4.9-3 .9-4.9s-2.3-2.5-.9-4.9C4.8 5.3 5.6 5.2 7.3 5.2c2.5 0 2-2.8 4.7-2.8Z" />
    <circle cx="12" cy="12" r="3.2" />
  </>
)

export const IconAdjustments = icon(
  <>
    <path d="M3 7.5h8M13 16.5h8" />
    <circle cx="17.5" cy="7.5" r="3.2" />
    <circle cx="6.5" cy="16.5" r="3.2" />
  </>
)

export const IconPuzzle = icon(
  <path d="M3.5 10q0-4 4-4h1q.75 0 .75-.75a2.75 2.75 0 0 1 5.5 0Q14.75 6 15.5 6h1q4 0 4 4v.4q0 .8-.85.6a2.65 2.65 0 1 0 0 5q.85-.2.85.6v.4q0 4-4 4h-9q-4 0-4-4Z" />
)

export const IconPalette = icon(
  <>
    <path d="M12 2.5a9.5 9.5 0 1 0 0 19c1.8 0 2.5-1.5 1.5-3s-.25-3.5 2-3.5H18c2 0 3.5-1.5 3.5-4 0-5-4.5-8.5-9.5-8.5Z" />
    <circle cx="7" cy="11" r="1" />
    <circle cx="11.5" cy="7" r="1" />
    <circle cx="16.5" cy="9" r="1" />
  </>
)

export const IconMoon = icon(
  <path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008" />
)

export const IconUser = icon(
  <>
    <circle cx="12" cy="7" r="4.2" />
    <path d="M4 19c0-6.5 16-6.5 16 0q0 2-3 2H7q-3 0-3-2Z" />
  </>
)

export const IconMail = icon(
  <>
    <path d="M6.5,5H17.5c2.68,0,4,1.32,4,4V15c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V9c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M3.5 7l5.8 4.5q2.7 2.1 5.4 0L20.5 7" />
  </>
)

export const IconLock = icon(
  <>
    <path d="M8,10H16c2.68,0,4,1.32,4,4V17c0,2.68,-1.32,4,-4,4H8c-2.68,0,-4,-1.32,-4,-4V14c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2" />
  </>
)

export const IconKey = icon(<path d={keyPath} />)

export const IconShield = icon(
  <path d="M4 9q0-3 2.7-3.8l3.8-1.5q1.5-.7 3 0l3.8 1.5Q20 6 20 9c0 5-1.6 8.7-6.5 11.6q-1.5.9-3 0C5.6 17.7 4 14 4 9Z" />
)

export const IconShieldCheck = icon(
  <>
    <path d="M4 9q0-3 2.7-3.8l3.8-1.5q1.5-.7 3 0l3.8 1.5Q20 6 20 9c0 5-1.6 8.7-6.5 11.6q-1.5.9-3 0C5.6 17.7 4 14 4 9Z" />
    <path d="M8.6 12l2.3 2.3 4.5-4.6" />
  </>
)

export const IconEye = icon(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M3 10q3.6-5.3 9-5.3t9 5.3q1.4 2 0 4-3.6 5.3-9 5.3T3 14q-1.4-2 0-4Z" />
  </>
)

export const IconEyeOff = icon(
  <>
    <path d="M10.585 10.587a2 2 0 0 0 2.829 2.828" />
    <path d="M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87" />
    <path d="M3 3l18 18" />
  </>
)

export const IconCookie = icon(
  <>
    <path d="M8 13v.01" />
    <path d="M12 17v.01" />
    <path d="M12 12v.01" />
    <path d="M16 14v.01" />
    <path d="M11 8v.01" />
    <path d="M13.148 3.476l2.667 1.104a4 4 0 0 0 4.656 6.14l.053 .132a3 3 0 0 1 0 2.296q -.745 1.18 -1.024 1.852q -.283 .684 -.66 2.216a3 3 0 0 1 -1.624 1.623q -1.572 .394 -2.216 .661q -.712 .295 -1.852 1.024a3 3 0 0 1 -2.296 0q -1.203 -.754 -1.852 -1.024q -.707 -.292 -2.216 -.66a3 3 0 0 1 -1.623 -1.624q -.397 -1.577 -.661 -2.216q -.298 -.718 -1.024 -1.852a3 3 0 0 1 0 -2.296q .719 -1.116 1.024 -1.852q .257 -.62 .66 -2.216a3 3 0 0 1 1.624 -1.623q 1.547 -.384 2.216 -.661q .687 -.285 1.852 -1.024a3 3 0 0 1 2.296 0" />
  </>
)

export const IconInfoCircle = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v.1M10.8 11.2H12v5h1.2" />
  </>
)

export const IconHelpCircle = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.4 9c.5-3.5 6.1-3 5.3.5-.5 1.9-2.7 1.8-2.7 3.7M12 16.6v.1" />
  </>
)

export const IconAlertCircle = icon(
  <>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 7v6m0 3.5v.25" />
  </>
)

export const IconCircleCheck = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12l2.1 2.1q.8.8 1.6 0L16 9.8" />
  </>
)

export const IconLoader2 = icon(
  <path d="M12 3a9 9 0 1 0 9 9" />
)

export const IconHourglass = icon(
  <path d="M9 3h6q5 0 3 4-1 2.2-4 4-1.5 1 0 2 3 1.8 4 4 2 4-3 4H9q-5 0-3-4 1-2.2 4-4 1.5-1 0-2-3-1.8-4-4-2-4 3-4ZM6.5 7h11" />
)

export const IconToastTimer = icon(
  <circle cx="12" cy="12" r="9" pathLength="1" />
)

export const IconStar = icon(
  <path d="M10.5 4q1.5-3 3 0l1.7 3.5 4.1.6q3 .5.9 2.8l-3 3 .7 4.1q.5 3.2-2.3 1.7L12 17.8l-3.6 1.9Q5.6 21.2 6.1 18l.7-4.1-3-3Q1.7 8.6 4.7 8.1l4.1-.6Z" />
)

export const IconBook = icon(
  <path d="M12 6Q9 3.5 5 4q-2.5.3-2.5 3v10q0 2 2.3 1.8 4-.5 7.2 1.7 3.2-2.2 7.2-1.7 2.3.2 2.3-1.8V7q0-2.7-2.5-3-4-.5-7 2v14.5" />
)

export const IconBriefcase = icon(
  <>
    <path d="M6.5,6.5H17.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V10.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M8.5 6.5q0-4 3.5-4t3.5 4M3 12q9 4 18 0M12 13v2" />
  </>
)

export const IconGift = icon(
  <>
    <path d="M5,8H19c1.68,0,2.5,0.82,2.5,2.5V10.5c0,1.68,-0.82,2.5,-2.5,2.5H5c-1.68,0,-2.5,-0.82,-2.5,-2.5V10.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M4.5 13v3q0 5 5 5h5q5 0 5-5v-3M12 8v13M12 8Q11 2.5 8 2.5C4 2.5 4 8 8 8m4 0q1-5.5 4-5.5c4 0 4 5.5 0 5.5" />
  </>
)

export const IconMoodSmile = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 10v.5M16 10v.5M9 14.5q3 3 6 0" />
  </>
)

export const IconBolt = icon(
  <path d="M12 4q2-2.5 2 .5V10h4q2.3 0 .8 2L12 20q-2 2.5-2-.5V14H6q-2.3 0-.8-2Z" />
)

export const IconFlame = icon(
  <path d="M10.6 2.5C10 7 4.6 9.1 4.6 14a7.4 7.4 0 0 0 14.8 0c0-5.1-4.5-9.5-8.8-11.5ZM12.6 11.4c-.2 2.3-4 3.8-4 6.6a3.4 3.4 0 0 0 6.8 0c0-2.6-1.2-4.9-2.8-6.6Z" />
)

export const IconSparkles = icon(
  <>
    <path d="M15.087 6.33C15.414 5.48 16.586 5.48 16.913 6.33L17.985 9.102Q18.236 9.764 18.898 10.015L21.67 11.087C22.52 11.414 22.52 12.586 21.67 12.913L18.898 13.985Q18.236 14.236 17.985 14.898L16.913 17.67C16.586 18.52 15.414 18.52 15.087 17.67L14.015 14.898Q13.764 14.236 13.102 13.985L10.33 12.913C9.48 12.586 9.48 11.414 10.33 11.087L13.102 10.015Q13.764 9.764 14.015 9.102L15.087 6.33Z" fill="currentColor" strokeWidth="0.5" />
    <path d="M4.891 4.02C5.109 3.453 5.891 3.453 6.109 4.02L6.823 5.868Q6.991 6.309 7.432 6.477L9.28 7.191C9.847 7.409 9.847 8.191 9.28 8.409L7.432 9.123Q6.991 9.291 6.823 9.732L6.109 11.58C5.891 12.147 5.109 12.147 4.891 11.58L4.177 9.732Q4.009 9.291 3.568 9.123L1.72 8.409C1.153 8.191 1.153 7.409 1.72 7.191L3.568 6.477Q4.009 6.309 4.177 5.868L4.891 4.02Z" fill="currentColor" strokeWidth="0.5" />
    <path d="M7.143 14.415C7.307 13.99 7.893 13.99 8.057 14.415L8.592 15.801Q8.718 16.132 9.049 16.258L10.435 16.793C10.86 16.957 10.86 17.543 10.435 17.707L9.049 18.242Q8.718 18.368 8.592 18.699L8.057 20.085C7.893 20.51 7.307 20.51 7.143 20.085L6.608 18.699Q6.482 18.368 6.151 18.242L4.765 17.707C4.34 17.543 4.34 16.957 4.765 16.793L6.151 16.258Q6.482 16.132 6.608 15.801L7.143 14.415Z" fill="currentColor" strokeWidth="0.5" />
  </>
)

export const IconWand = icon(
  <path d="M4 17 15 6q1.5-1.5 3 0t0 3L7 20q-1.5 1.5-3 0t0-3ZM12 9l3 3M6 3v5M3.5 5.5h5M18 15v5m-2.5-2.5h5" />
)

// Solid variants
export const IconLayoutSidebarSolid = icon(
  <path d="M7 3H17C20.57 3 22.5 4.93 22.5 8.5V15.5C22.5 19.07 20.57 21 17 21H7C3.43 21 1.5 19.07 1.5 15.5V8.5C1.5 4.93 3.43 3 7 3ZM10 5V19H17C19.47 19 20.5 17.97 20.5 15.5V8.5C20.5 6.03 19.47 5 17 5Z" fillRule="evenodd" fill="currentColor" stroke="none" />
)

export const IconFolderSolid = icon(
  <path fillRule="evenodd" d="M1.875 14L1.875 11.2L15 11.2C15.497 11.2 15.9 10.797 15.9 10.3C15.9 9.803 15.497 9.4 15 9.4L1.875 9.4L1.875 9Q1.875 3.175 7.5 3.175L8.3 3.175Q10.195 3.175 11.901 4.54Q13.194 5.575 14.5 5.575L17 5.575Q22.125 5.575 22.125 10.8L22.125 15.2Q22.125 20.825 16.5 20.825L7.5 20.825Q1.875 20.825 1.875 15.2L1.875 14Z" fill="currentColor" stroke="none" />
)

export const IconFolderOpenSolid = icon(
  <path fillRule="evenodd" d="M1.775 15L1.775 8Q1.775 5.661 2.886 4.471Q4.002 3.275 6.2 3.275L8.2 3.275Q9.754 3.275 11.23 4.446Q12.653 5.575 14.2 5.575L17.5 5.575Q18.933 5.575 19.671 6.204Q20.425 6.846 20.425 8.1C20.425 8.224 20.324 8.325 20.2 8.325L8 8.325Q4.859 8.325 3.812 11.275C3.811 11.279 3.809 11.283 3.807 11.287L2.207 15.087C2.159 15.202 2.027 15.256 1.913 15.207C1.829 15.172 1.775 15.091 1.775 15ZM2.936 17.414L4.936 12.414Q6.028 9.5 9 9.5L20 9.5Q21.743 9.5 22.441 10.548Q23.11 11.551 22.574 13.158C22.573 13.163 22.571 13.168 22.569 13.173L20.869 17.773Q19.81 20.8 16.3 20.8L6.5 20.8Q4.43 20.8 3.461 19.967Q2.367 19.025 2.929 17.434C2.931 17.427 2.933 17.421 2.936 17.414Z" fill="currentColor" stroke="none" />
)

export const IconAddToFolderSolid = icon(
  <path fillRule="evenodd" d="M1.875 9.425L1.875 9Q1.875 3.175 7.5 3.175L8.3 3.175Q10.195 3.175 11.901 4.54Q13.194 5.575 14.5 5.575L17 5.575Q22.125 5.575 22.125 10.8L22.125 12.284C20.951 11.355 19.497 10.85 18 10.85C14.327 10.85 11.35 13.827 11.35 17.5C11.35 18.667 11.657 19.814 12.241 20.825L7.5 20.825Q1.875 20.825 1.875 15.2L1.875 14L1.875 11.175L12 11.175C12.483 11.175 12.875 10.783 12.875 10.3C12.875 9.817 12.483 9.425 12 9.425L1.875 9.425ZM19.1 16.4L19.1 13.5C19.1 12.892 18.608 12.4 18 12.4C17.392 12.4 16.9 12.892 16.9 13.5L16.9 16.4L14 16.4C13.392 16.4 12.9 16.892 12.9 17.5C12.9 18.108 13.392 18.6 14 18.6L16.9 18.6L16.9 21.5C16.9 22.108 17.392 22.6 18 22.6C18.608 22.6 19.1 22.108 19.1 21.5L19.1 18.6L22 18.6C22.608 18.6 23.1 18.108 23.1 17.5C23.1 16.892 22.608 16.4 22 16.4L19.1 16.4Z" fill="currentColor" stroke="none" />
)

export const IconRemoveFromFolderSolid = icon(
  <path fillRule="evenodd" d="M1.875 9.425L1.875 9Q1.875 3.175 7.5 3.175L8.3 3.175Q10.195 3.175 11.901 4.54Q13.194 5.575 14.5 5.575L17 5.575Q22.125 5.575 22.125 10.8L22.125 12.284C20.951 11.355 19.497 10.85 18 10.85C14.327 10.85 11.35 13.827 11.35 17.5C11.35 18.667 11.657 19.814 12.241 20.825L7.5 20.825Q1.875 20.825 1.875 15.2L1.875 14L1.875 11.175L12 11.175C12.483 11.175 12.875 10.783 12.875 10.3C12.875 9.817 12.483 9.425 12 9.425L1.875 9.425ZM19.556 17.5L21.578 15.478C22.007 15.048 22.007 14.352 21.578 13.922C21.372 13.716 21.092 13.6 20.8 13.6C20.508 13.6 20.228 13.716 20.022 13.922L18 15.944L15.978 13.922C15.548 13.493 14.852 13.493 14.422 13.922C13.993 14.352 13.993 15.048 14.422 15.478L16.444 17.5L14.422 19.522C14.216 19.728 14.1 20.008 14.1 20.3C14.1 20.592 14.216 20.872 14.422 21.078C14.852 21.507 15.548 21.507 15.978 21.078L18 19.056L20.022 21.078C20.452 21.507 21.148 21.507 21.578 21.078C22.007 20.648 22.007 19.952 21.578 19.522L19.556 17.5Z" fill="currentColor" stroke="none" />
)

export const IconHomeSolid = icon(
  <path fillRule="evenodd" d="M2.375 12Q2.375 8.7 5.11 6.512L8.1 4.02Q12 0.677 15.907 4.025L18.9 6.52Q21.625 8.7 21.625 12L21.625 16Q21.625 21.625 16 21.625L8 21.625Q2.375 21.625 2.375 16L2.375 12ZM9.5 15.05L14.5 15.05C15.025 15.05 15.45 15.475 15.45 16C15.45 16.525 15.025 16.95 14.5 16.95L9.5 16.95C8.975 16.95 8.55 16.525 8.55 16C8.55 15.475 8.975 15.05 9.5 15.05Z" fill="currentColor" stroke="none" />
)

export const IconCompassSolid = icon(
  <path fillRule="evenodd" d="M2.375 12L2.375 12Q2.374 8.012 5.193 5.192Q8.012 2.372 12 2.372Q15.988 2.372 18.807 5.192Q21.626 8.012 21.625 12Q21.626 15.988 18.807 18.808Q15.988 21.628 12 21.628Q8.012 21.628 5.193 18.808Q2.374 15.988 2.375 12ZM7.446 14.788L9.546 10.388C9.553 10.372 9.562 10.356 9.571 10.34Q9.879 9.8 10.476 9.502L14.788 7.446Q15.974 6.873 16.538 7.437Q17.086 7.986 16.565 9.188C16.562 9.196 16.558 9.204 16.554 9.212L14.454 13.612C14.447 13.628 14.438 13.644 14.429 13.66Q14.121 14.2 13.524 14.498L9.212 16.554Q8.026 17.127 7.462 16.563Q6.914 16.014 7.435 14.812C7.438 14.804 7.442 14.796 7.446 14.788Z" fill="currentColor" stroke="none" />
)

export const IconTerminal2Solid = icon(
  <path fillRule="evenodd" d="M7.5 2.875L16.5 2.875Q21.125 2.875 21.125 7.5L21.125 16.5Q21.125 21.125 16.5 21.125L7.5 21.125Q2.875 21.125 2.875 16.5L2.875 7.5Q2.875 2.875 7.5 2.875ZM10.607 10.693L8.507 8.593C8.117 8.202 7.483 8.202 7.093 8.593C6.702 8.983 6.702 9.617 7.093 10.007L9.086 12L7.093 13.993C6.905 14.18 6.8 14.435 6.8 14.7C6.8 14.965 6.905 15.22 7.093 15.407C7.483 15.798 8.117 15.798 8.507 15.407L10.607 13.307Q11.2 12.714 11.2 12Q11.2 11.286 10.607 10.693ZM17 14L13.5 14C12.948 14 12.5 14.448 12.5 15C12.5 15.552 12.948 16 13.5 16L17 16C17.552 16 18 15.552 18 15C18 14.448 17.552 14 17 14Z" fill="currentColor" stroke="none" />
)

export const IconPaletteSolid = icon(
  <path fillRule="evenodd" d="M12 1.875Q16.085 1.875 19.032 4.4Q22.125 7.052 22.125 11Q22.125 15.625 18 15.625L15.5 15.625Q14.261 15.625 13.84 16.467Q13.436 17.277 14.02 18.153Q14.974 19.584 14.361 20.837Q13.732 22.125 12 22.125Q7.806 22.125 4.841 19.159Q1.875 16.194 1.875 12Q1.875 7.806 4.841 4.841Q7.806 1.875 12 1.875ZM11.5 5.5Q10 5.5 10 7Q10 8.5 11.5 8.5Q13 8.5 13 7Q13 5.5 11.5 5.5ZM15 9Q15 7.5 16.5 7.5Q18 7.5 18 9Q18 10.5 16.5 10.5Q15 10.5 15 9ZM5.5 11Q5.5 9.5 7 9.5Q8.5 9.5 8.5 11Q8.5 12.5 7 12.5Q5.5 12.5 5.5 11Z" fill="currentColor" stroke="none" />
)

export const IconBookmarkSolid = icon(
  <path fillRule="evenodd" d="M10 2.375Q4.375 2.375 4.375 8L4.375 18.5Q4.375 20.754 5.428 21.386Q6.518 22.039 8.357 20.813L10.66 19.211Q12 18.265 13.343 19.213L15.653 20.82Q17.482 22.039 18.572 21.386Q19.625 20.754 19.625 18.5L19.625 8Q19.625 2.375 14 2.375L10 2.375Z" fill="currentColor" stroke="none" />
)

export const IconStarSolid = icon(
  <path fillRule="evenodd" d="M12 1.875Q10.864 1.875 9.941 3.72L9.938 3.727L8.382 6.929L4.597 7.484Q2.722 7.796 2.38 8.859Q2.044 9.904 3.338 11.321C3.345 11.328 3.351 11.335 3.358 11.342L6.13 14.113L5.482 17.904Q5.174 19.878 6.054 20.528Q6.947 21.188 8.692 20.253L12 18.507L15.305 20.251Q17.053 21.188 17.946 20.528Q18.826 19.878 18.516 17.895L17.87 14.113L20.642 11.342C20.649 11.335 20.655 11.328 20.662 11.321Q21.956 9.904 21.62 8.859Q21.278 7.796 19.39 7.482L15.618 6.929L14.059 3.72Q13.136 1.875 12 1.875Z" fill="currentColor" stroke="none" />
)

export const IconBookSolid = icon(
  <path fillRule="evenodd" d="M19.074 3.379Q15.571 2.942 12.782 4.666C12.827 4.772 12.85 4.885 12.85 5L12.85 20.694Q15.666 18.988 19.122 19.42C19.13 19.421 19.138 19.422 19.146 19.423Q20.541 19.544 21.31 18.942Q22.125 18.305 22.125 17L22.125 7Q22.125 3.746 19.074 3.379ZM4.922 3.38Q8.428 2.942 11.218 4.666C11.173 4.772 11.15 4.885 11.15 5L11.15 20.694Q8.334 18.988 4.878 19.42C4.87 19.421 4.862 19.422 4.854 19.423Q3.459 19.544 2.69 18.942Q1.875 18.305 1.875 17L1.875 7Q1.875 3.746 4.922 3.38Z" fill="currentColor" stroke="none" />
)

export const IconBriefcaseSolid = icon(
  <path fillRule="evenodd" d="M8.547 2.776Q7.553 3.912 7.42 5.875L6.5 5.875Q1.875 5.875 1.875 10.5L1.875 10.876Q6.487 12.876 11.1 13.054L11.1 12C11.1 11.503 11.503 11.1 12 11.1C12.497 11.1 12.9 11.503 12.9 12L12.9 13.054Q17.513 12.876 22.125 10.876L22.125 10.5Q22.125 5.875 17.5 5.875L16.582 5.875Q16.309 1.4 12 1.4Q9.751 1.4 8.547 2.776ZM14.374 5.875L9.626 5.875Q9.726 4.769 10.203 4.224Q10.749 3.6 12 3.6Q13.251 3.6 13.797 4.224Q14.274 4.769 14.374 5.875ZM11.1 14.913Q6.488 14.747 1.875 12.882L1.875 16.5Q1.875 18.769 3.053 19.947Q4.231 21.125 6.5 21.125L17.5 21.125Q22.125 21.125 22.125 16.5L22.125 12.882Q17.513 14.747 12.9 14.913L12.9 16C12.9 16.497 12.497 16.9 12 16.9C11.503 16.9 11.1 16.497 11.1 16L11.1 14.913Z" fill="currentColor" stroke="none" />
)

export const IconBoltSolid = icon(
  <path fillRule="evenodd" d="M11.518 3.602L4.724 11.595C4.716 11.605 4.708 11.615 4.7 11.625Q3.739 12.906 4.07 13.732Q4.427 14.625 6 14.625L9.375 14.625L9.375 19.5Q9.375 21.488 10.348 21.731Q11.235 21.953 12.482 20.398L19.276 12.405C19.284 12.395 19.292 12.385 19.3 12.375Q20.261 11.094 19.93 10.268Q19.573 9.375 18 9.375L14.625 9.375L14.625 4.5Q14.625 2.512 13.652 2.269Q12.765 2.047 11.518 3.602Z" fill="currentColor" stroke="none" />
)

export const IconFlameSolid = icon(
  <path fillRule="evenodd" d="M9.98 2.417C9.989 2.355 10.007 2.294 10.033 2.236C10.103 2.086 10.23 1.97 10.386 1.913C10.541 1.856 10.713 1.863 10.864 1.933Q14.55 3.648 17.092 6.686Q20.025 10.193 20.025 14Q20.023 17.323 17.673 19.672Q15.323 22.021 12 22.021Q8.677 22.021 6.327 19.672Q3.977 17.323 3.975 14Q3.975 11.164 7.172 7.37Q9.724 4.342 9.98 2.417ZM12.6 11.4C12.4 13.7 8.6 15.2 8.6 18C8.6 19.878 10.122 21.4 12 21.4C13.878 21.4 15.4 19.878 15.4 18C15.4 15.4 14.2 13.1 12.6 11.4Z" fill="currentColor" stroke="none" />
)

export const IconSparklesSolid = icon(
  <path fillRule="evenodd" d="M4.481 3.861L4.48 3.862L3.766 5.711Q3.668 5.968 3.409 6.067L1.562 6.78Q0.855 7.052 0.855 7.8Q0.855 8.548 1.561 8.819L3.411 9.534Q3.668 9.632 3.767 9.891L4.48 11.738Q4.752 12.445 5.5 12.445Q6.248 12.445 6.519 11.739L7.234 9.889Q7.332 9.632 7.591 9.533L9.438 8.82Q10.145 8.548 10.145 7.8Q10.145 7.052 9.439 6.781L7.589 6.066Q7.332 5.968 7.233 5.709L6.52 3.862Q6.248 3.155 5.5 3.155Q4.753 3.155 4.481 3.861ZM14.677 6.171L14.676 6.172L13.604 8.946Q13.423 9.423 12.943 9.605L10.172 10.676Q9.253 11.03 9.252 12Q9.253 12.97 10.171 13.323L12.946 14.396Q13.423 14.577 13.605 15.057L14.676 17.828Q15.03 18.748 16 18.748Q16.97 18.747 17.323 17.829L18.396 15.054Q18.577 14.577 19.057 14.395L21.828 13.324Q22.748 12.97 22.748 12Q22.747 11.03 21.829 10.677L19.054 9.604Q18.577 9.423 18.395 8.943L17.324 6.172Q16.97 5.253 16 5.253Q15.03 5.253 14.677 6.171ZM6.733 14.257L6.733 14.257Q6.964 13.656 7.6 13.656Q8.236 13.656 8.467 14.257L9.002 15.643Q9.059 15.791 9.206 15.847L10.593 16.383Q11.194 16.614 11.194 17.25Q11.194 17.886 10.593 18.117L9.207 18.652Q9.059 18.709 9.003 18.856L8.467 20.243Q8.236 20.844 7.6 20.844Q6.964 20.844 6.733 20.243L6.198 18.857Q6.141 18.709 5.994 18.653L4.607 18.117Q4.006 17.886 4.006 17.25Q4.006 16.614 4.607 16.383L5.993 15.848Q6.141 15.791 6.197 15.644L6.733 14.257Z" fill="currentColor" stroke="none" />
)
