// Cooper · 2px & solid · https://app.paper.design/file/01M9QV8NF8FJTEF26MY514T12K/Pa2/a2OY
// Includes artwork adapted from Tabler Icons (see icons.LICENSE).
import { solidIcons } from './solidIcons'
import type { ReactNode, SVGProps } from 'react'
import { keyPath, minusPath, plusPath } from '../../shared/iconPaths'

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children' | 'stroke' | 'strokeWidth'> & {
  size?: number | string
}

function icon(geometry: ReactNode, solid?: ReactNode) {
  // Keep one SVG so state changes preserve size, color, and accessibility props.
  const artwork = solid ? (
    <>
      <g className="icon-outline">{geometry}</g>
      <g className="icon-solid" display="none">{solid}</g>
    </>
  ) : geometry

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
        {artwork}
      </svg>
    )
  }
}

export type Icon = ReturnType<typeof icon>

export const IconArrowLeft = icon(
  <path d="M20 12H4.1M10 6l-5 5q-1 1 0 2l5 5" />,
  solidIcons.ArrowLeft
)

export const IconArrowRight = icon(
  <path d="M4 12h15.9M14 6l5 5q1 1 0 2l-5 5" />,
  solidIcons.ArrowRight
)

export const IconChevronUp = icon(
  <path d="M6 14.5l4.6-4.6q1.4-1.4 2.8 0l4.6 4.6" />,
  solidIcons.ChevronUp
)

export const IconChevronDown = icon(
  <path d="M6 9.5l4.6 4.6q1.4 1.4 2.8 0L18 9.5" />,
  solidIcons.ChevronDown
)

export const IconChevronLeft = icon(
  <path d="M14.5 6l-4.6 4.6q-1.4 1.4 0 2.8l4.6 4.6" />,
  solidIcons.ChevronLeft
)

export const IconChevronRight = icon(
  <path d="M9.5 6l4.6 4.6q1.4 1.4 0 2.8L9.5 18" />,
  solidIcons.ChevronRight
)

export const IconArrowUpRight = icon(
  <path d="M6 18 17.2 6.8M9 6h6q3 0 3 3v6" />,
  solidIcons.ArrowUpRight
)

export const IconArrowBigDown = icon(
  <path d="M11 3.25H13C14.55 3.25 15.25 3.95 15.25 5.5V10.5H18.75C20.35 10.5 20.9 11.85 19.75 13L13.6 19.15Q12 20.75 10.4 19.15L4.25 13C3.1 11.85 3.65 10.5 5.25 10.5H8.75V5.5C8.75 3.95 9.45 3.25 11 3.25Z" />,
  solidIcons.ArrowBigDown
)

export const IconCircleArrowLeft = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M16 12H8m3-3.3L8.4 11.3q-.7.7 0 1.4l2.6 2.6" />
  </>,
  solidIcons.CircleArrowLeft
)

export const IconCircleArrowRight = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12h8m-3-3.3 2.6 2.6q.7.7 0 1.4L13 15.3" />
  </>,
  solidIcons.CircleArrowRight
)

export const IconCircleArrowDown = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v8m-3.3-3 2.6 2.6q.7.7 1.4 0l2.6-2.6" />
  </>,
  solidIcons.CircleArrowDown
)

export const IconArrowBackUp = icon(
  <path d="M8.5 4.5 4 9q-1 1 0 2l4.5 4.5M4 10h11a5 5 0 0 1 0 10h-2" />,
  solidIcons.ArrowBackUp
)

export const IconArrowForwardUp = icon(
  <path d="M15.5 4.5 20 9q1 1 0 2l-4.5 4.5M20 10H9a5 5 0 0 0 0 10h2" />,
  solidIcons.ArrowForwardUp
)

export const IconCornerDownLeft = icon(
  <path d="M20 5v5q0 4-4 4H4m5-5-4 4q-1 1 0 2l4 4" />,
  solidIcons.CornerDownLeft
)

export const IconExternalLink = icon(
  <path d="M10 4H9q-5.5 0-5.5 5.5V15q0 5.5 5.5 5.5h5.5q5.5 0 5.5-5.5v-1M11 13l9-9m-6-.5h4q2.5 0 2.5 2.5v4" />,
  solidIcons.ExternalLink
)

export const IconLink = icon(
  <>
    <path d="M9 15l6 -6" />
    <path d="M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464" />
    <path d="M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463" />
  </>,
  solidIcons.Link
)

export const IconHome = icon(
  <path d="M3 12q0-3 2.5-5l3-2.5q3.5-3 7 0l3 2.5Q21 9 21 12v4q0 5-5 5H8q-5 0-5-5ZM9.5 16h5" />,
  solidIcons.Home
)

export const IconSearch = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
  </>,
  solidIcons.Search
)

export const IconCompass = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.1 15.1l2.1-4.4q.2-.35.6-.55l4.3-2.05q1.45-.7.8.8l-2.1 4.4q-.2.35-.6.55l-4.3 2.05q-1.45.7-.8-.8Z" />
  </>,
  solidIcons.Compass
)

export const IconWorld = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M3.5 12h17M12 3c-5 3.5-5 14.5 0 18 5-3.5 5-14.5 0-18Z" />
  </>,
  solidIcons.World
)

export const IconGlobe = icon(
  <>
    <path d="M7 9a4 4 0 1 0 8 0a4 4 0 0 0 -8 0" />
    <path d="M5.75 15a8.015 8.015 0 1 0 9.25 -13" />
    <path d="M11 17v4" />
    <path d="M7 21h8" />
  </>,
  solidIcons.Globe
)

export const IconHistory = icon(
  <>
    <path d="M12 8l0 4l2 2" />
    <path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5" />
  </>,
  solidIcons.History
)

export const IconClock = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 6.8v4.6q0 .7-.55 1.15L8.6 15" />
  </>,
  solidIcons.Clock
)

export const IconRoute = icon(
  <>
    <path d="M3 19a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" />
    <path d="M19 7a2 2 0 1 0 0 -4a2 2 0 0 0 0 4" />
    <path d="M11 19h5.5a3.5 3.5 0 0 0 0 -7h-8a3.5 3.5 0 0 1 0 -7h4.5" />
  </>,
  solidIcons.Route
)

export const IconRefresh = icon(
  <>
    <path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4" />
    <path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />
  </>,
  solidIcons.Refresh
)

export const IconReload = icon(
  <path d="M20 10a8.2 8.2 0 1 0-.9 6M14 10h3q3 0 3-3V4" />,
  solidIcons.Reload
)

export const IconRestore = icon(
  <>
    <path d="M3.06 13a9 9 0 1 0 .49 -4.087" />
    <path d="M3 4.001v5h5" />
    <path d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
  </>,
  solidIcons.Restore
)

export const IconRotateClockwise = icon(
  <path d="M4.05 11a8 8 0 1 1 .5 4m-.5 5v-5h5" />,
  solidIcons.RotateClockwise
)

export const IconReset = IconArrowBackUp

export const IconZoomIn = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
    <path d="M7.4 10.6h6.4M10.6 7.4v6.4" />
  </>,
  solidIcons.ZoomIn
)

export const IconZoomOut = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
    <path d="M7.4 10.6h6.4" />
  </>,
  solidIcons.ZoomOut
)

export const IconZoomScan = icon(
  <>
    <path d="M3.5 9Q3.5 3.5 9 3.5m6 0q5.5 0 5.5 5.5m0 6q0 5.5-5.5 5.5m-6 0q-5.5 0-5.5-5.5" />
    <circle cx="11" cy="11" r="3.3" />
    <path d="M13.5 13.5 16 16" />
  </>,
  solidIcons.ZoomScan
)

export const IconAppWindow = icon(
  <>
    <path d="M7,4H17c3.02,0,4.5,1.48,4.5,4.5V15.5c0,3.02,-1.48,4.5,-4.5,4.5H7c-3.02,0,-4.5,-1.48,-4.5,-4.5V8.5c0,-3.02,1.48,-4.5,4.5,-4.5Z" />
    <path d="M3 9h18M6.5 6.6h.1M9.5 6.6h.1" />
  </>,
  solidIcons.AppWindow
)

export const IconWindow = icon(
  <>
    <path d="M7,4H17c3.02,0,4.5,1.48,4.5,4.5V15.5c0,3.02,-1.48,4.5,-4.5,4.5H7c-3.02,0,-4.5,-1.48,-4.5,-4.5V8.5c0,-3.02,1.48,-4.5,4.5,-4.5Z" />
    <path d="M3 9.5h18" />
  </>,
  solidIcons.Window
)

export const IconLayoutGrid = icon(
  <>
    <circle cx="7" cy="7" r="3.5" />
    <circle cx="17" cy="7" r="3.5" />
    <circle cx="7" cy="17" r="3.5" />
    <path d="M15.7,13.5H18.3c1.47,0,2.2,0.73,2.2,2.2V18.3c0,1.47,-0.73,2.2,-2.2,2.2H15.7c-1.47,0,-2.2,-0.73,-2.2,-2.2V15.7c0,-1.47,0.73,-2.2,2.2,-2.2Z" />
  </>,
  solidIcons.LayoutGrid
)

export const IconLayoutSidebar = icon(
  <path d="M7 4H17C20.02 4 21.5 5.48 21.5 8.5V15.5C21.5 18.52 20.02 20 17 20H7C3.98 20 2.5 18.52 2.5 15.5V8.5C2.5 5.48 3.98 4 7 4ZM9 4.5V19.5" />,
  solidIcons.LayoutSidebar
)

export const IconBoxMultiple = icon(
  <>
    <path d="M11.5,2.5H17.5c2.68,0,4,1.32,4,4V12.5c0,2.68,-1.32,4,-4,4H11.5c-2.68,0,-4,-1.32,-4,-4V6.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M16 19.5q-1 2-4 2H7q-4.5 0-4.5-4.5v-5q0-3 2-4" />
  </>,
  solidIcons.BoxMultiple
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
  </>,
  solidIcons.ArrowsMaximize
)

export const IconMaximize = icon(
  <path d="M3.5 9Q3.5 3.5 9 3.5m6 0q5.5 0 5.5 5.5m0 6q0 5.5-5.5 5.5m-6 0q-5.5 0-5.5-5.5" />,
  solidIcons.Maximize
)

export const IconMinimize = icon(
  <path d={minusPath} />,
  solidIcons.Minimize
)

export const IconMaximizeWindow = icon(
  <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />,
  solidIcons.MaximizeWindow
)

export const IconRestoreWindow = icon(
  <>
    <path d="M6.5,7.5H13c2.35,0,3.5,1.15,3.5,3.5V17.5c0,2.35,-1.15,3.5,-3.5,3.5H6.5c-2.35,0,-3.5,-1.15,-3.5,-3.5V11c0,-2.35,1.15,-3.5,3.5,-3.5Z" />
    <path d="M8 4.5Q9 3 12 3h4q5 0 5 5v4q0 3-1.5 4" />
  </>,
  solidIcons.RestoreWindow
)

export const IconCloseWindow = icon(
  <path d="M5.5 5.5l13 13m0-13-13 13" />,
  solidIcons.CloseWindow
)

export const IconMenu2 = icon(
  <path d="M3 5.5h18M3 12h18M3 18.5h18" />,
  solidIcons.Menu2
)

export const IconDots = icon(
  <>
    <circle cx="5" cy="12" r="1.25" />
    <circle cx="12" cy="12" r="1.25" />
    <circle cx="19" cy="12" r="1.25" />
  </>,
  solidIcons.Dots
)

export const IconSelect = icon(
  <>
    <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M8.5 10.5l2.5 2.6q1 1 2 0l2.5-2.6" />
  </>,
  solidIcons.Select
)

export const IconFolder = icon(
  <path d="M2.5 14V9c0-3.8 1.2-5.2 5-5.2h.8c3.3 0 3.1 2.4 6.2 2.4H17c3.2 0 4.5 1.4 4.5 4.6v4.4c0 3.6-1.4 5-5 5h-9c-3.6 0-5-1.4-5-5V14Z" />,
  solidIcons.Folder
)

export const IconFolderOpen = icon(
  <path d="M20.5 10.6C20.5 7.5 19.3 6.2 16.2 6.2H14.5C11.4 6.2 11.6 3.8 8.3 3.8H7.5C3.7 3.8 2.5 5.2 2.5 9V17.8C2.5 19.4 3.1 20.2 4.3 20.2M4.3 20.2C5.5 20.2 5.95 19.5 6.35 18.15L7.85 13.1C8.45 11.1 9.35 10.6 11.45 10.6H20.1C22 10.6 22.55 11.35 22 13.2L20.75 17.4C20.1 19.55 19.1 20.2 16.8 20.2H4.3Z" />,
  solidIcons.FolderOpen
)

export const IconAddToFolder = icon(
  <path d="M2.5 14V9c0-3.8 1.2-5.2 5-5.2h.8c3.3 0 3.1 2.4 6.2 2.4H17c3.2 0 4.5 1.4 4.5 4.6V11M2.5 14v1q0 5 5 5h3M3 10.8h10M14 17.5h8M18 13.5v8" />,
  solidIcons.AddToFolder
)

export const IconRemoveFromFolder = icon(
  <path d="M2.5 14V9c0-3.8 1.2-5.2 5-5.2h.8c3.3 0 3.1 2.4 6.2 2.4H17c3.2 0 4.5 1.4 4.5 4.6V11M2.5 14v1q0 5 5 5h3M3 10.8h10M15.2 14.7l5.6 5.6M20.8 14.7l-5.6 5.6" />,
  solidIcons.RemoveFromFolder
)

export const IconStack = icon(
  <path d="M4 9q-2.6-1.3 0-2.6l6-3q2-1 4 0l6 3q2.6 1.3 0 2.6l-6 3q-2 1-4 0ZM3 12.5l7 3.5q2 1 4 0l7-3.5M3 17l7 3.5q2 1 4 0l7-3.5" />,
  solidIcons.Stack
)

export const IconStack2 = icon(
  <path d="M4 10q-2.6-1.5 0-3l6-3.5q2-1.1 4 0L20 7q2.6 1.5 0 3l-6 3.5q-2 1.1-4 0ZM3 15.5l7 4q2 1.1 4 0l7-4" />,
  solidIcons.Stack2
)

export const IconAddToSpace = icon(
  <path d="M4 9q-2.6-1.3 0-2.6l6-3q2-1 4 0l6 3q2.6 1.3 0 2.6l-6 3q-2 1-4 0ZM3 12.5l7 3.5M3 17l7 3.5M14 17.5h8M18 13.5v8" />,
  solidIcons.AddToSpace
)

export const IconRemoveFromSpace = icon(
  <path d="M4 9q-2.6-1.3 0-2.6l6-3q2-1 4 0l6 3q2.6 1.3 0 2.6l-6 3q-2 1-4 0ZM3 12.5l7 3.5M3 17l7 3.5M15.2 14.7l5.6 5.6M20.8 14.7l-5.6 5.6" />,
  solidIcons.RemoveFromSpace
)

export const IconPath = icon(
  <>
    <path d="M5.5 9V18.5Q5.5 20.5 7.5 20.5H9.5M5.5 14H9.5" />
    <path d="M2.5 5Q2.5 3 4.5 3H6.5Q8.5 3 8.5 5V7Q8.5 9 6.5 9H4.5Q2.5 9 2.5 7Z" />
    <path d="M12.5 6H21.5M13.5 14H21.5M13.5 20.5H21.5" />
  </>,
  solidIcons.Path
)

export const IconBinaryTree = icon(
  <>
    <circle cx="12" cy="5.5" r="2.9" />
    <circle cx="5.8" cy="18.5" r="2.9" />
    <circle cx="18.2" cy="18.5" r="2.9" />
    <path d="M12 8.4v1q0 2.6-3 2.6t-3.2 3.6M12 9.4q0 2.6 3 2.6t3.2 3.6" />
  </>,
  solidIcons.BinaryTree
)

export const IconGitBranch = icon(
  <>
    <circle cx="6.5" cy="5.5" r="2.8" />
    <circle cx="6.5" cy="18.5" r="2.8" />
    <circle cx="17.5" cy="5.5" r="2.8" />
    <path d="M6.5 8.3v7.4M6.5 15q1-3 5.5-3t5.5-3.7" />
  </>,
  solidIcons.GitBranch
)

export const IconBranch = IconGitBranch

export const IconPin = icon(
  <path d="M3 21l6-6M6 11q-1-1.2.6-1.6l2.7-.7 4.3-4.3Q15 3 16.4 4.4l3.2 3.2q1.4 1.4 0 2.8l-4.3 4.3-.7 2.7q-.4 1.6-1.6.6Z" />,
  solidIcons.Pin
)

export const IconPinned = icon(
  <>
    <path d="M9 4v6l-2 4v2h10v-2l-2 -4v-6" />
    <path d="M12 16l0 5" />
    <path d="M8 4l8 0" />
  </>,
  solidIcons.Pinned
)

export const IconPinnedOff = icon(
  <>
    <path d="M9 4v1" />
    <path d="M9 9v1l-2 4v2h9" />
    <path d="M16 12l-1 -2v-6" />
    <path d="M12 16v5" />
    <path d="M8 4h8" />
    <path d="M3 3l18 18" />
  </>,
  solidIcons.PinnedOff
)

export const IconBookmark = icon(
  <path d="M5 8q0-5 5-5h4q5 0 5 5v10.5q0 3.8-3 1.8l-2.3-1.6q-1.7-1.2-3.4 0L8 20.3q-3 2-3-1.8Z" />,
  solidIcons.Bookmark
)

export const IconFileText = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M8 13h8M8 17h5" />,
  solidIcons.FileText
)

export const IconFileCheck = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M8.5 15l2.4 2.4 4.7-5" />,
  solidIcons.FileCheck
)

export const IconFileX = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M9.5 12.5l5 5m0-5-5 5" />,
  solidIcons.FileX
)

export const IconFileArrowRight = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M8.5 15h7m-3-3 3 3-3 3" />,
  solidIcons.FileArrowRight
)

export const IconFileImport = icon(
  <path d="M10 21.5H9q-5 0-5-5.5V8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5v1M13 3v3.5q0 3 3 3h3M13 17h9m-5-4-3.4 3.4q-.6.6 0 1.2L17 21" />,
  solidIcons.FileImport
)

export const IconFileExport = icon(
  <path d="M10 21.5H9q-5 0-5-5.5V8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5v1M13 3v3.5q0 3 3 3h3M13 17h9m-4-4 3.4 3.4q.6.6 0 1.2L18 21" />,
  solidIcons.FileExport
)

export const IconFileDownload = icon(
  <path d="M4 8q0-5.5 5-5.5h3q2 0 3.5 1.5l3 3Q20 8.5 20 10.5V16q0 5.5-5 5.5H9q-5 0-5-5.5ZM13 3v3.5q0 3 3 3h3M12 11v7m-3-3 3 3 3-3" />,
  solidIcons.FileDownload
)

export const IconDownload = icon(
  <path d="M12 3v11m-4.5-4 3.3 3.4q1.2 1.2 2.4 0l3.3-3.4M3.5 15.5q0 5 5 5h7q5 0 5-5" />,
  solidIcons.Download
)

export const IconDeviceFloppy = icon(
  <>
    <path d="M8 3h5q2 0 3.5 1.5l3 3Q21 9 21 11v5q0 5-5 5H8q-5 0-5-5V8q0-5 5-5ZM8 3v3q0 2.5 2.5 2.5H14" />
    <circle cx="12" cy="15" r="2.6" />
  </>,
  solidIcons.DeviceFloppy
)

export const IconPrinter = icon(
  <>
    <path d="M9,14H15c1.68,0,2.5,0.82,2.5,2.5V18.5c0,1.68,-0.82,2.5,-2.5,2.5H9c-1.68,0,-2.5,-0.82,-2.5,-2.5V16.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M6.5 17q-4 0-4-4.5T7 8h10q4.5 0 4.5 4.5T17.5 17M7 8V6q0-3.5 3.5-3.5h3Q17 2.5 17 6v2M17 11h.1" />
  </>,
  solidIcons.Printer
)

export const IconClipboard = icon(
  <>
    <path d="M10.5,2.5H13.5c1.68,0,2.5,0.82,2.5,2.5V5c0,1.68,-0.82,2.5,-2.5,2.5H10.5c-1.68,0,-2.5,-0.82,-2.5,-2.5V5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M8 5q-4 0-4 5v6q0 5 5 5h6q5 0 5-5v-6q0-5-4-5M9 13h6" />
  </>,
  solidIcons.Clipboard
)

export const IconCopy = icon(
  <>
    <path d="M6.5,7.5H12.5c2.68,0,4,1.32,4,4V17.5c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V11.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M8 4.5q1-2 4-2h5q4.5 0 4.5 4.5v5q0 3-2 4" />
  </>,
  solidIcons.Copy
)

export const IconCut = icon(
  <>
    <path d="M3 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" />
    <path d="M3 17a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" />
    <path d="M8.6 8.6l10.4 10.4" />
    <path d="M8.6 15.4l10.4 -10.4" />
  </>,
  solidIcons.Cut
)

export const IconTrash = icon(
  <path d="M3.5 6.5h17M9 6q0-3.5 3-3.5T15 6M5 7l.8 10q.3 4 4.3 4h3.8q4 0 4.3-4L19 7M10 11v5m4-5v5" />,
  solidIcons.Trash
)

export const IconEdit = icon(
  <path d="M10 4H9c-4 0-5.5 1.5-5.5 5.5V15c0 4 1.5 5.5 5.5 5.5h5.5c4 0 5.5-1.5 5.5-5.5v-1M10 14.7l2.2-.5q.9-.2 1.55-.85l6.7-6.7a2.4 2.4 0 0 0-3.4-3.4l-6.7 6.7q-.65.65-.85 1.55L9 13.7q-.3 1.3 1 1Z" />,
  solidIcons.Edit
)

export const IconPencil = icon(
  <path d="M3.5 18.7l.5-2.5q.3-1.6 1.5-2.8l9.6-9.6a3.5 3.5 0 0 1 5 5l-9.6 9.6Q9.3 19.6 7.7 20l-2.5.5q-2.2.4-1.7-1.8ZM13 6l5 5" />,
  solidIcons.Pencil
)

export const IconHighlight = icon(
  <>
    <path d="M3 19h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4" />
    <path d="M12.5 5.5l4 4" />
    <path d="M4.5 13.5l4 4" />
    <path d="M21 15v4h-8l4 -4l4 0" />
  </>,
  solidIcons.Highlight
)

export const IconEraser = icon(
  <>
    <path d="M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3" />
    <path d="M18 13.3l-6.3 -6.3" />
  </>,
  solidIcons.Eraser
)

export const IconClick = icon(
  <path d="M11.6 12.8q-.6-1.9 1.3-1.3l8 2.6q1.6.55.05 1.25l-3.3 1.4q-.7.3-1 1l-1.3 3.1q-.7 1.6-1.25-.05ZM10 5.7 9 2.5M5.7 10 2.5 9m4.4 6.1-2.5 2.5M15.1 7l2.5-2.5" />,
  solidIcons.Click
)

export const IconKeyboard = icon(
  <>
    <path d="M6.5,5H17.5c2.68,0,4,1.32,4,4V15c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V9c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M6.5 9.5h.1m3.5 0h.1m3.5 0h.1m3.5 0h.1M6.5 14.5h.1M10 14.5h4m3.3 0h.1" />
  </>,
  solidIcons.Keyboard
)

export const IconCommand = icon(
  <path d="M7 9a2 2 0 1 1 2 -2v10a2 2 0 1 1 -2 -2h10a2 2 0 1 1 -2 2v-10a2 2 0 1 1 2 2h-10" />,
  solidIcons.Command
)

export const IconAsterisk = icon(
  <path d="M12 3.5v17M4.64 7.75l14.72 8.5M4.64 16.25l14.72-8.5" />,
  solidIcons.Asterisk
)

export const IconPlus = icon(
  <path d={plusPath} />,
  solidIcons.Plus
)

export const IconMinus = IconMinimize

export const IconCheck = icon(
  <path d="M4 12.4l4.2 4.2q1.1 1.1 2.2 0L20 6.8" />,
  solidIcons.Check
)

export const IconX = IconCloseWindow

export const IconCode = icon(
  <path d="M7 7l-4 4q-1 1 0 2l4 4m10-10 4 4q1 1 0 2l-4 4M14 4l-4 16" />,
  solidIcons.Code
)

export const IconTerminal2 = icon(
  <>
    <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M7.8 9.3 9.9 11.4q.6.6 0 1.2l-2.1 2.1M13.5 15H17" />
  </>,
  solidIcons.Terminal2
)

export const IconZoomCode = icon(
  <>
    <circle cx="10.6" cy="10.6" r="7.8" />
    <path d="M16.3 16.3 21 21" />
    <path d="M9 8.5l-2 2.1 2 2.1m3-4.2 2 2.1-2 2.1" />
  </>,
  solidIcons.ZoomCode
)

export const IconPlayerTrackPrev = icon(
  <path d="M20 7q0-4-3.5-1.8L9.1 10q-3 2 0 4l7.4 4.8Q20 21 20 17ZM4 4.5v15" />,
  solidIcons.PlayerTrackPrev
)

export const IconRewindBackward10 = icon(
  <>
    <path d="M12.5 4.21A8.8 8.8 0 1 1 5.5 7.07" />
    <path d="M13 2.35Q13 1.05 11.9 1.88L9.6 3.65Q8.9 4.2 9.6 4.75L11.9 6.52Q13 7.35 13 6.05Z" fill="currentColor" stroke="none" />
    <path d="M7.7 11.2 9.3 10.1Q9.65 9.9 9.65 10.35V16" strokeWidth="1.65" />
    <ellipse cx="14.35" cy="13" rx="2.05" ry="3.05" strokeWidth="1.65" />
  </>,
  solidIcons.RewindBackward10
)

export const IconPlayerPlay = icon(
  <path d="M6 7.5q0-5 4.3-2.5l8 4.6q4.2 2.4 0 4.8l-8 4.6Q6 21.5 6 16.5Z" />,
  solidIcons.PlayerPlay
)

export const IconPlayerPause = icon(
  <>
    <path d="M7.5,4H7.5c1.68,0,2.5,0.82,2.5,2.5V17.5c0,1.68,-0.82,2.5,-2.5,2.5H7.5c-1.68,0,-2.5,-0.82,-2.5,-2.5V6.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M16.5,4H16.5c1.68,0,2.5,0.82,2.5,2.5V17.5c0,1.68,-0.82,2.5,-2.5,2.5H16.5c-1.68,0,-2.5,-0.82,-2.5,-2.5V6.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
  </>,
  solidIcons.PlayerPause
)

export const IconRewindForward10 = icon(
  <>
    <path d="M11.5 4.21A8.8 8.8 0 1 0 18.5 7.07" />
    <path d="M11 2.35Q11 1.05 12.1 1.88L14.4 3.65Q15.1 4.2 14.4 4.75L12.1 6.52Q11 7.35 11 6.05Z" fill="currentColor" stroke="none" />
    <path d="M7.7 11.2 9.3 10.1Q9.65 9.9 9.65 10.35V16" strokeWidth="1.65" />
    <ellipse cx="14.35" cy="13" rx="2.05" ry="3.05" strokeWidth="1.65" />
  </>,
  solidIcons.RewindForward10
)

export const IconPlayerTrackNext = icon(
  <path d="M4 7q0-4 3.5-1.8l7.4 4.8q3 2 0 4l-7.4 4.8Q4 21 4 17ZM20 4.5v15" />,
  solidIcons.PlayerTrackNext
)

export const IconRepeat = icon(
  <>
    <path d="M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3" />
    <path d="M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3" />
  </>,
  solidIcons.Repeat
)

export const IconMusic = icon(
  <>
    <circle cx="6" cy="17" r="3.2" />
    <circle cx="17" cy="16" r="3.2" />
    <path d="M9.2 17V7q0-2.5 2.5-3l6-1q2.5-.4 2.5 2.1V16M9.2 9l11-2" />
  </>,
  solidIcons.Music
)

export const IconVolume = icon(
  <path d="M7 8.5l3.4-3.3Q13 3 13 6.5v11q0 3.5-2.6 1.3L7 15.5H5.5Q2.7 15.5 2.7 12t2.8-3.5ZM16.5 9q2.5 3 0 6m3-9q5 6 0 12" />,
  solidIcons.Volume
)

export const IconVolumeOff = icon(
  <path d="M7 8.5l3.4-3.3Q13 3 13 6.5v11q0 3.5-2.6 1.3L7 15.5H5.5Q2.7 15.5 2.7 12t2.8-3.5ZM16.8 10l4.5 4.5m0-4.5-4.5 4.5" />,
  solidIcons.VolumeOff
)

export const IconMute = IconVolumeOff

export const IconUnmute = icon(
  <path d="M7 8.5l3.4-3.3Q13 3 13 6.5v11q0 3.5-2.6 1.3L7 15.5H5.5Q2.7 15.5 2.7 12t2.8-3.5ZM17 8.5q4 3.5 0 7" />,
  solidIcons.Unmute
)

export const IconVideo = icon(
  <>
    <path d="M6.5,5H11.5c2.68,0,4,1.32,4,4V15c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V9c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M15.5 10 19 7.5q2.5-1.7 2.5 1.5v6q0 3.2-2.5 1.5L15.5 14" />
  </>,
  solidIcons.Video
)

export const IconMicrophone = icon(
  <>
    <rect x="8.5" y="2.5" width="7" height="12" rx="3.5" />
    <path d="M4.5 11.5q0 6.5 7.5 6.5t7.5-6.5M12 18v3.5" />
  </>
)

export const IconMapPin = icon(
  <>
    <path d="M12 21.5q-7.5-6-7.5-11.5a7.5 7.5 0 0 1 15 0q0 5.5-7.5 11.5Z" />
    <circle cx="12" cy="10" r="2.6" />
  </>
)

export const IconBell = icon(
  <path d="M6 10a6 6 0 0 1 12 0q0 4 1.6 5.6 1.2 1.9-1.1 1.9h-13q-2.3 0-1.1-1.9Q6 14 6 10ZM10 21h4" />
)

export const IconPictureInPicture = icon(
  <>
    <path d="M7,4H17c3.02,0,4.5,1.48,4.5,4.5V15.5c0,3.02,-1.48,4.5,-4.5,4.5H7c-3.02,0,-4.5,-1.48,-4.5,-4.5V8.5c0,-3.02,1.48,-4.5,4.5,-4.5Z" />
    <path d="M13.7,11H16.4c1.34,0,2,0.66,2,2V15c0,1.34,-0.66,2,-2,2H13.7c-1.34,0,-2,-0.66,-2,-2V13c0,-1.34,0.66,-2,2,-2Z" />
  </>,
  solidIcons.PictureInPicture
)

export const IconPictureInPictureOff = icon(
  <path d="M8 18H6.5q-4 0-4-4V7.5q0-4 4-4h9q4 0 4 4V8M6.5 11V7.5H10M6.5 7.5l3.2 3.2M14 12h4.5q3 0 3 3v2.5q0 3-3 3H14q-3 0-3-3V15q0-3 3-3Z" />,
  solidIcons.PictureInPictureOff
)

export const IconPhoto = icon(
  <>
    <path d="M7.5,3.5H16.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H7.5c-2.68,0,-4,-1.32,-4,-4V7.5c0,-2.68,1.32,-4,4,-4Z" />
    <circle cx="15.5" cy="8.7" r="1.35" />
    <path d="M4 16.5l4.5-4.3q1.8-1.7 3.6 0l7 6.7" />
  </>,
  solidIcons.Photo
)

export const IconSettings = icon(
  <>
    <path d="M12 2.4c2.7 0 2.2 2.8 4.7 2.8 1.7 0 2.5.1 3.5 1.9 1.4 2.4-.9 3-.9 4.9s2.3 2.5.9 4.9c-1 1.8-1.8 1.9-3.5 1.9-2.5 0-2 2.8-4.7 2.8s-2.2-2.8-4.7-2.8c-1.7 0-2.5-.1-3.5-1.9-1.4-2.4.9-3 .9-4.9s-2.3-2.5-.9-4.9C4.8 5.3 5.6 5.2 7.3 5.2c2.5 0 2-2.8 4.7-2.8Z" />
    <circle cx="12" cy="12" r="3.2" />
  </>,
  solidIcons.Settings
)

export const IconAdjustments = icon(
  <>
    <path d="M3 7.5h8M13 16.5h8" />
    <circle cx="17.5" cy="7.5" r="3.2" />
    <circle cx="6.5" cy="16.5" r="3.2" />
  </>,
  solidIcons.Adjustments
)

export const IconPuzzle = icon(
  <path d="M3.5 10q0-4 4-4h1q.75 0 .75-.75a2.75 2.75 0 0 1 5.5 0Q14.75 6 15.5 6h1q4 0 4 4v.4q0 .8-.85.6a2.65 2.65 0 1 0 0 5q.85-.2.85.6v.4q0 4-4 4h-9q-4 0-4-4Z" />,
  solidIcons.Puzzle
)

export const IconPalette = icon(
  <>
    <path d="M12 2.5a9.5 9.5 0 1 0 0 19c1.8 0 2.5-1.5 1.5-3s-.25-3.5 2-3.5H18c2 0 3.5-1.5 3.5-4 0-5-4.5-8.5-9.5-8.5Z" />
    <circle cx="7" cy="11" r="1" />
    <circle cx="11.5" cy="7" r="1" />
    <circle cx="16.5" cy="9" r="1" />
  </>,
  solidIcons.Palette
)

export const IconMoon = icon(
  <path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008" />,
  solidIcons.Moon
)

export const IconUser = icon(
  <>
    <circle cx="12" cy="7" r="4.2" />
    <path d="M4 19c0-6.5 16-6.5 16 0q0 2-3 2H7q-3 0-3-2Z" />
  </>,
  solidIcons.User
)

export const IconMail = icon(
  <>
    <path d="M6.5,5H17.5c2.68,0,4,1.32,4,4V15c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V9c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M3.5 7l5.8 4.5q2.7 2.1 5.4 0L20.5 7" />
  </>,
  solidIcons.Mail
)

export const IconLock = icon(
  <>
    <path d="M8,10H16c2.68,0,4,1.32,4,4V17c0,2.68,-1.32,4,-4,4H8c-2.68,0,-4,-1.32,-4,-4V14c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2" />
  </>,
  solidIcons.Lock
)

export const IconKey = icon(<path d={keyPath} />, solidIcons.Key)

export const IconShield = icon(
  <path d="M4 9q0-3 2.7-3.8l3.8-1.5q1.5-.7 3 0l3.8 1.5Q20 6 20 9c0 5-1.6 8.7-6.5 11.6q-1.5.9-3 0C5.6 17.7 4 14 4 9Z" />,
  solidIcons.Shield
)

export const IconShieldCheck = icon(
  <>
    <path d="M4 9q0-3 2.7-3.8l3.8-1.5q1.5-.7 3 0l3.8 1.5Q20 6 20 9c0 5-1.6 8.7-6.5 11.6q-1.5.9-3 0C5.6 17.7 4 14 4 9Z" />
    <path d="M8.6 12l2.3 2.3 4.5-4.6" />
  </>,
  solidIcons.ShieldCheck
)

export const IconEye = icon(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M3 10q3.6-5.3 9-5.3t9 5.3q1.4 2 0 4-3.6 5.3-9 5.3T3 14q-1.4-2 0-4Z" />
  </>,
  solidIcons.Eye
)

export const IconEyeOff = icon(
  <>
    <path d="M10.585 10.587a2 2 0 0 0 2.829 2.828" />
    <path d="M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87" />
    <path d="M3 3l18 18" />
  </>,
  solidIcons.EyeOff
)

export const IconCookie = icon(
  <>
    <path d="M8 13v.01" />
    <path d="M12 17v.01" />
    <path d="M12 12v.01" />
    <path d="M16 14v.01" />
    <path d="M11 8v.01" />
    <path d="M13.148 3.476l2.667 1.104a4 4 0 0 0 4.656 6.14l.053 .132a3 3 0 0 1 0 2.296q -.745 1.18 -1.024 1.852q -.283 .684 -.66 2.216a3 3 0 0 1 -1.624 1.623q -1.572 .394 -2.216 .661q -.712 .295 -1.852 1.024a3 3 0 0 1 -2.296 0q -1.203 -.754 -1.852 -1.024q -.707 -.292 -2.216 -.66a3 3 0 0 1 -1.623 -1.624q -.397 -1.577 -.661 -2.216q -.298 -.718 -1.024 -1.852a3 3 0 0 1 0 -2.296q .719 -1.116 1.024 -1.852q .257 -.62 .66 -2.216a3 3 0 0 1 1.624 -1.623q 1.547 -.384 2.216 -.661q .687 -.285 1.852 -1.024a3 3 0 0 1 2.296 0" />
  </>,
  solidIcons.Cookie
)

export const IconInfoCircle = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v.1M10.8 11.2H12v5h1.2" />
  </>,
  solidIcons.InfoCircle
)

export const IconHelpCircle = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.4 9c.5-3.5 6.1-3 5.3.5-.5 1.9-2.7 1.8-2.7 3.7M12 16.6v.1" />
  </>,
  solidIcons.HelpCircle
)

export const IconAlertCircle = icon(
  <>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 7v6m0 3.5v.25" />
  </>,
  solidIcons.AlertCircle
)

export const IconCircleCheck = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12l2.1 2.1q.8.8 1.6 0L16 9.8" />
  </>,
  solidIcons.CircleCheck
)

export const IconLoader2 = icon(
  <path d="M12 3a9 9 0 1 0 9 9" />,
  solidIcons.Loader2
)

export const IconHourglass = icon(
  <path d="M9 3h6q5 0 3 4-1 2.2-4 4-1.5 1 0 2 3 1.8 4 4 2 4-3 4H9q-5 0-3-4 1-2.2 4-4 1.5-1 0-2-3-1.8-4-4-2-4 3-4ZM6.5 7h11" />,
  solidIcons.Hourglass
)

export const IconToastTimer = icon(
  <circle cx="12" cy="12" r="9" pathLength="1" />,
  solidIcons.ToastTimer
)

export const IconStar = icon(
  <path d="M10.5 4q1.5-3 3 0l1.7 3.5 4.1.6q3 .5.9 2.8l-3 3 .7 4.1q.5 3.2-2.3 1.7L12 17.8l-3.6 1.9Q5.6 21.2 6.1 18l.7-4.1-3-3Q1.7 8.6 4.7 8.1l4.1-.6Z" />,
  solidIcons.Star
)

export const IconBook = icon(
  <path d="M12 6Q9 3.5 5 4q-2.5.3-2.5 3v10q0 2 2.3 1.8 4-.5 7.2 1.7 3.2-2.2 7.2-1.7 2.3.2 2.3-1.8V7q0-2.7-2.5-3-4-.5-7 2v14.5" />,
  solidIcons.Book
)

export const IconBriefcase = icon(
  <>
    <path d="M6.5,6.5H17.5c2.68,0,4,1.32,4,4V16.5c0,2.68,-1.32,4,-4,4H6.5c-2.68,0,-4,-1.32,-4,-4V10.5c0,-2.68,1.32,-4,4,-4Z" />
    <path d="M8.5 6.5q0-4 3.5-4t3.5 4M3 12q9 4 18 0M12 13v2" />
  </>,
  solidIcons.Briefcase
)

export const IconGift = icon(
  <>
    <path d="M5,8H19c1.68,0,2.5,0.82,2.5,2.5V10.5c0,1.68,-0.82,2.5,-2.5,2.5H5c-1.68,0,-2.5,-0.82,-2.5,-2.5V10.5c0,-1.68,0.82,-2.5,2.5,-2.5Z" />
    <path d="M4.5 13v3q0 5 5 5h5q5 0 5-5v-3M12 8v13M12 8Q11 2.5 8 2.5C4 2.5 4 8 8 8m4 0q1-5.5 4-5.5c4 0 4 5.5 0 5.5" />
  </>,
  solidIcons.Gift
)

export const IconMoodSmile = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 10v.5M16 10v.5M9 14.5q3 3 6 0" />
  </>,
  solidIcons.MoodSmile
)

export const IconBolt = icon(
  <path d="M12 4q2-2.5 2 .5V10h4q2.3 0 .8 2L12 20q-2 2.5-2-.5V14H6q-2.3 0-.8-2Z" />,
  solidIcons.Bolt
)

export const IconFlame = icon(
  <path d="M10.6 2.5C10 7 4.6 9.1 4.6 14a7.4 7.4 0 0 0 14.8 0c0-5.1-4.5-9.5-8.8-11.5ZM12.6 11.4c-.2 2.3-4 3.8-4 6.6a3.4 3.4 0 0 0 6.8 0c0-2.6-1.2-4.9-2.8-6.6Z" />,
  solidIcons.Flame
)

export const IconSparkles = icon(
  <>
    <path d="M15.087 6.33C15.414 5.48 16.586 5.48 16.913 6.33L17.985 9.102Q18.236 9.764 18.898 10.015L21.67 11.087C22.52 11.414 22.52 12.586 21.67 12.913L18.898 13.985Q18.236 14.236 17.985 14.898L16.913 17.67C16.586 18.52 15.414 18.52 15.087 17.67L14.015 14.898Q13.764 14.236 13.102 13.985L10.33 12.913C9.48 12.586 9.48 11.414 10.33 11.087L13.102 10.015Q13.764 9.764 14.015 9.102L15.087 6.33Z" fill="currentColor" strokeWidth="0.5" />
    <path d="M4.891 4.02C5.109 3.453 5.891 3.453 6.109 4.02L6.823 5.868Q6.991 6.309 7.432 6.477L9.28 7.191C9.847 7.409 9.847 8.191 9.28 8.409L7.432 9.123Q6.991 9.291 6.823 9.732L6.109 11.58C5.891 12.147 5.109 12.147 4.891 11.58L4.177 9.732Q4.009 9.291 3.568 9.123L1.72 8.409C1.153 8.191 1.153 7.409 1.72 7.191L3.568 6.477Q4.009 6.309 4.177 5.868L4.891 4.02Z" fill="currentColor" strokeWidth="0.5" />
    <path d="M7.143 14.415C7.307 13.99 7.893 13.99 8.057 14.415L8.592 15.801Q8.718 16.132 9.049 16.258L10.435 16.793C10.86 16.957 10.86 17.543 10.435 17.707L9.049 18.242Q8.718 18.368 8.592 18.699L8.057 20.085C7.893 20.51 7.307 20.51 7.143 20.085L6.608 18.699Q6.482 18.368 6.151 18.242L4.765 17.707C4.34 17.543 4.34 16.957 4.765 16.793L6.151 16.258Q6.482 16.132 6.608 15.801L7.143 14.415Z" fill="currentColor" strokeWidth="0.5" />
  </>,
  solidIcons.Sparkles
)

export const IconWand = icon(
  <path d="M4 17 15 6q1.5-1.5 3 0t0 3L7 20q-1.5 1.5-3 0t0-3ZM12 9l3 3M6 3v5M3.5 5.5h5M18 15v5m-2.5-2.5h5" />,
  solidIcons.Wand
)

// Solid variants
export const IconLayoutSidebarSolid = icon(solidIcons.LayoutSidebar)
export const IconFolderSolid = icon(solidIcons.Folder)
export const IconFolderOpenSolid = icon(solidIcons.FolderOpen)
export const IconAddToFolderSolid = icon(solidIcons.AddToFolder)
export const IconRemoveFromFolderSolid = icon(solidIcons.RemoveFromFolder)
export const IconHomeSolid = icon(solidIcons.Home)
export const IconCompassSolid = icon(solidIcons.Compass)
export const IconTerminal2Solid = icon(solidIcons.Terminal2)
export const IconPaletteSolid = icon(solidIcons.Palette)
export const IconBookmarkSolid = icon(solidIcons.Bookmark)
export const IconStarSolid = icon(solidIcons.Star)
export const IconBookSolid = icon(solidIcons.Book)
export const IconBriefcaseSolid = icon(solidIcons.Briefcase)
export const IconBoltSolid = icon(solidIcons.Bolt)
export const IconFlameSolid = icon(solidIcons.Flame)
export const IconSparklesSolid = icon(solidIcons.Sparkles)
