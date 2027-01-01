import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource/pt-serif/400.css'
import '@fontsource/pt-serif/700.css'
import { Workspace } from './data/workspace'
import { App } from './App'
import './theme.css'
createRoot(document.getElementById('root')!).render(
  <Workspace>
    <App />
  </Workspace>,
)
