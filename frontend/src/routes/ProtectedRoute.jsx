import { useSelector } from 'react-redux'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { ROLE_DESTINATIONS } from './roleDestinations'

export default function ProtectedRoute() {
  const { pathname } = useLocation()
  const { status, profile } = useSelector((state) => state.session)

  if (status === 'guest') {
    return <Navigate replace to="/login" />
  }

  if (profile && pathname !== ROLE_DESTINATIONS[profile.role]) {
    return <Navigate replace to={ROLE_DESTINATIONS[profile.role]} />
  }

  return <Outlet />
}
