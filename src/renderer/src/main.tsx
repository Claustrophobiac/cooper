import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Palette } from './Palette'
import './styles.css'

// The same bundle renders the sidebar, or the ⌘K overlay when loaded with #palette.
const isPalette = location.hash === '#palette'
if (isPalette) document.documentElement.dataset.view = 'palette'

createRoot(document.getElementById('root')!).render(<StrictMode>{isPalette ? <Palette /> : <App />}</StrictMode>)
