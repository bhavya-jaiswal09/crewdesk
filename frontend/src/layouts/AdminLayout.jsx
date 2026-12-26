import { ClipboardList, LayoutGrid, MessageSquare, Network, UsersRound } from 'lucide-react'
import { useSelector } from 'react-redux'
import { matchPath, NavLink, Outlet, useLocation } from 'react-router-dom'
import WorkspacePage from '../pages/WorkspacePage'
import { ADMIN_PATHS } from '../routes/roleDestinations'
import DashboardLayout from './DashboardLayout'

const navigation = [
  { label: 'Overview', path: ADMIN_PATHS.overview, Icon: LayoutGrid },
  { label: 'Teams', path: ADMIN_PATHS.teams, Icon: Network },
  { label: 'Employees', path: ADMIN_PATHS.employees, Icon: UsersRound },
  { label: 'Tasks', path: ADMIN_PATHS.tasks, Icon: ClipboardList },
  { label: 'Messages', path: ADMIN_PATHS.messages, Icon: MessageSquare },
]

export default function AdminLayout() {
  const profile = useSelector((state) => state.session.profile)
  const unread = useSelector((state) => state.chat.unread)
  const { pathname } = useLocation()
  const pageTitle = navigation.find(({ path }) =>
    matchPath(path, pathname),
  )?.label

  if (!profile?.isActive) return <WorkspacePage />

  return (
    <DashboardLayout
      profile={profile}
      roleLabel="Organization admin"
      sectionTitle="Organization Management"
      pageTitle={pageTitle}
      navigation={navigation.map(({ label, path, Icon }) => (
        <li key={path}>
          <NavLink
            end
            to={path}
            className={({ isActive }) =>
              `flex min-h-11 items-center gap-3 rounded border-l-2 px-3 py-2 text-sm font-semibold ${isActive ? 'border-blue-300 bg-white/10' : 'border-transparent hover:bg-white/10'}`
            }
          >
            <Icon size={17} aria-hidden="true" />
            {label}
            {path === ADMIN_PATHS.messages && unread > 0 && (
              <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs text-brand-navy" aria-label={unread + ' unread messages'}>
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </NavLink>
        </li>
      ))}
    >
      <Outlet />
    </DashboardLayout>
  )
}
