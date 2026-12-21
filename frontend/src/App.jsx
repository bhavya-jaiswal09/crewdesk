import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import WorkspacePage from './pages/WorkspacePage'
import NotFoundPage from './pages/NotFoundPage'
import OrganizationDetailsPage from './pages/owner/OrganizationDetailsPage'
import OrganizationsPage from './pages/owner/OrganizationsPage'
import OwnerDashboard from './pages/owner/OwnerDashboard'
import OwnerLayout from './pages/owner/OwnerLayout'
import ProtectedRoute from './routes/ProtectedRoute'
import SessionRoutes from './routes/SessionRoutes'
import {
  OWNER_ORGANIZATION_DETAILS_PATH,
  OWNER_ORGANIZATIONS_PATH,
  ROLE_DESTINATIONS,
} from './routes/roleDestinations'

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
          <Route element={<OwnerLayout />}>
            <Route
              path={ROLE_DESTINATIONS.owner}
              element={<OwnerDashboard />}
            />
            <Route
              path={OWNER_ORGANIZATIONS_PATH}
              element={<OrganizationsPage />}
            />
            <Route
              path={OWNER_ORGANIZATION_DETAILS_PATH}
              element={<OrganizationDetailsPage />}
            />
          </Route>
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
