import { lazy, Suspense, useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import AdminLayout from './layouts/AdminLayout'
import AdminOverview from './pages/admin/AdminOverview'
import TeamsPage from './pages/admin/TeamsPage'
import EmployeesPage from './pages/admin/EmployeesPage'
import TasksPage from './pages/admin/TasksPage'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import EmployeeLayout from './layouts/EmployeeLayout'
import EmployeeOverview from './pages/employee/EmployeeOverview'
import MyTasksPage from './pages/employee/MyTasksPage'
import NotFoundPage from './pages/NotFoundPage'
import AdministratorsPage from './pages/owner/AdministratorsPage'
import OrganizationDetailsPage from './pages/owner/OrganizationDetailsPage'
import OrganizationsPage from './pages/owner/OrganizationsPage'
import OwnerDashboard from './pages/owner/OwnerDashboard'
import OwnerLayout from './pages/owner/OwnerLayout'
import ProtectedRoute from './routes/ProtectedRoute'
import SessionRoutes from './routes/SessionRoutes'
import {
  ADMIN_PATHS,
  EMPLOYEE_PATHS,
  OWNER_ADMINISTRATORS_PATH,
  OWNER_ORGANIZATION_DETAILS_PATH,
  OWNER_ORGANIZATIONS_PATH,
  ROLE_DESTINATIONS,
} from './routes/roleDestinations'

const MessagesPage = lazy(() => import('./pages/MessagesPage'))
const messagesRoute = (
  <Suspense fallback={<p role="status">Loading messages…</p>}>
    <MessagesPage />
  </Suspense>
)

const PAGE_TITLES = {
  '/': 'Team and task management',
  '/login': 'Sign in',
  '/signup': 'Workspace access',
  [OWNER_ADMINISTRATORS_PATH]: 'Administrators',
  [EMPLOYEE_PATHS.overview]: 'My workspace',
  [EMPLOYEE_PATHS.tasks]: 'My tasks',
  [ADMIN_PATHS.messages]: 'Messages',
  [EMPLOYEE_PATHS.messages]: 'Messages',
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
            <Route path={OWNER_ADMINISTRATORS_PATH} element={<AdministratorsPage />} />
          </Route>
          <Route element={<AdminLayout />}>
            <Route path={ADMIN_PATHS.overview} element={<AdminOverview />} />
            <Route path={ADMIN_PATHS.teams} element={<TeamsPage />} />
            <Route path={ADMIN_PATHS.employees} element={<EmployeesPage />} />
            <Route path={ADMIN_PATHS.tasks} element={<TasksPage />} />
            <Route path={ADMIN_PATHS.messages} element={messagesRoute} />
          </Route>
          <Route element={<EmployeeLayout />}>
            <Route
              path={EMPLOYEE_PATHS.overview}
              element={<EmployeeOverview />}
            />
            <Route path={EMPLOYEE_PATHS.tasks} element={<MyTasksPage />} />
            <Route path={EMPLOYEE_PATHS.messages} element={messagesRoute} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
