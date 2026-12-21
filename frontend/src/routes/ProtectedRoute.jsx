import { useSelector } from 'react-redux'
import { matchPath, Navigate, Outlet, useLocation } from 'react-router-dom'
import {
  ADMIN_PATHS,
  EMPLOYEE_PATHS,
  OWNER_ORGANIZATION_DETAILS_PATH,
  OWNER_ORGANIZATIONS_PATH,
  ROLE_DESTINATIONS,
} from './roleDestinations'

export default function ProtectedRoute() {
  const { pathname } = useLocation()
  const { status, profile } = useSelector((state) => state.session)

  if (status === 'guest') {
    return <Navigate replace to="/login" />
  }

  const isOwnerOrganizations =
    profile?.role === 'owner' &&
    (pathname === OWNER_ORGANIZATIONS_PATH ||
      matchPath(OWNER_ORGANIZATION_DETAILS_PATH, pathname))

  const isAdminPage =
    profile?.role === 'admin' &&
    Object.values(ADMIN_PATHS).some((path) => matchPath(path, pathname))

  const isEmployeePage =
    profile?.role === 'employee' &&
    Object.values(EMPLOYEE_PATHS).some((path) => matchPath(path, pathname))

  if (
    profile &&
    !isEmployeePage &&
    !isAdminPage &&
    !isOwnerOrganizations &&
    pathname !== ROLE_DESTINATIONS[profile.role]
  ) {
    return <Navigate replace to={ROLE_DESTINATIONS[profile.role]} />
  }

  return <Outlet />
}
