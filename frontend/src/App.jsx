import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import WorkspacePage from './pages/WorkspacePage'
import NotFoundPage from './pages/NotFoundPage'
import ProtectedRoute from './routes/ProtectedRoute'
import SessionRoutes from './routes/SessionRoutes'
import { ROLE_DESTINATIONS } from './routes/roleDestinations'

const PAGE_TITLES = {
  '/': 'Team and task management',
  '/login': 'Sign in',
  '/signup': 'Workspace access',
}

export default function App() {
  const { pathname } = useLocation()

  useEffect(() => {
    document.title = `CrewDesk — ${PAGE_TITLES[pathname] ?? 'Workspace'}`
  }, [pathname])

  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/signup" element={<SignupPage />} />

      <Route element={<SessionRoutes />}>
        <Route path="/login" element={<LoginPage />} />

        <Route element={<ProtectedRoute />}>
          <Route path={ROLE_DESTINATIONS.owner} element={<WorkspacePage />} />
          <Route path={ROLE_DESTINATIONS.admin} element={<WorkspacePage />} />
          <Route
            path={ROLE_DESTINATIONS.employee}
            element={<WorkspacePage />}
          />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
