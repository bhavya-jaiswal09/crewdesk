import { useSelector } from 'react-redux'
import { matchPath, Navigate, Outlet, useLocation } from 'react-router-dom'
import {
  ADMIN_PATHS,
  EMPLOYEE_PATHS,
  OWNER_ADMINISTRATORS_PATH,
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

  const isOwnerPage =
    profile?.role === 'owner' &&
    (matchPath(OWNER_ADMINISTRATORS_PATH, pathname) ||
      matchPath(OWNER_ORGANIZATIONS_PATH, pathname) ||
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
    !isOwnerPage &&
    pathname !== ROLE_DESTINATIONS[profile.role]
  ) {
    return <Navigate replace to={ROLE_DESTINATIONS[profile.role]} />
  }

  return <Outlet />
}
