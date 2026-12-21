import { useSelector } from 'react-redux'
import { matchPath, Navigate, Outlet, useLocation } from 'react-router-dom'
import {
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

  if (
    profile &&
    !isOwnerOrganizations &&
    pathname !== ROLE_DESTINATIONS[profile.role]
  ) {
    return <Navigate replace to={ROLE_DESTINATIONS[profile.role]} />
  }

  return <Outlet />
}
