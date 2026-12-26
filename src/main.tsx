import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './dispatch.css'
import './landing.css'
import { AuthGate } from './components/AuthGate.tsx'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthGate>
      <App />
    </AuthGate>
  </StrictMode>,
)
