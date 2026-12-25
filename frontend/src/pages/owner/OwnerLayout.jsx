import { useState } from 'react'
import { Building2, LayoutGrid, Users } from 'lucide-react'
import { useSelector } from 'react-redux'
import { NavLink, Outlet, useMatch } from 'react-router-dom'
import DashboardLayout from '../../layouts/DashboardLayout'
import {
  OWNER_ADMINISTRATORS_PATH,
  OWNER_ORGANIZATION_DETAILS_PATH,
  OWNER_ORGANIZATIONS_PATH,
  ROLE_DESTINATIONS,
} from '../../routes/roleDestinations'
import WorkspacePage from '../WorkspacePage'

export default function OwnerLayout() {
  const profile = useSelector((state) => state.session.profile)
  const isOrganizationsPage = useMatch({
    path: OWNER_ORGANIZATIONS_PATH,
    end: false,
  })
  const detailsMatch = useMatch(OWNER_ORGANIZATION_DETAILS_PATH)
  const isAdministratorsPage = useMatch(OWNER_ADMINISTRATORS_PATH)
  const [organization, setOrganization] = useState(null)
  const pageTitle = detailsMatch
    ? organization?.id === detailsMatch.params.organizationId
      ? organization.name
      : 'Organization details'
    : isOrganizationsPage
      ? 'Organizations'
      : isAdministratorsPage ? 'Administrators' : 'Overview'

  if (!profile?.isActive) return <WorkspacePage />

  const navClass = ({ isActive }) =>
    `flex min-h-11 items-center gap-3 rounded border-l-2 px-3 py-2 text-sm font-semibold ${isActive ? 'border-blue-300 bg-white/10' : 'border-transparent hover:bg-white/10'}`

  return (
    <DashboardLayout
      profile={profile}
      roleLabel="Platform owner"
      sectionTitle="Platform Management"
      pageTitle={pageTitle}
      navigation={
        <>
          <li>
            <NavLink end className={navClass} to={ROLE_DESTINATIONS.owner}>
              <LayoutGrid size={17} aria-hidden="true" />
              Overview
            </NavLink>
          </li>
          <li>
            <NavLink className={navClass} to={OWNER_ORGANIZATIONS_PATH}>
              <Building2 size={17} aria-hidden="true" />
              Organizations
            </NavLink>
          </li>
          <li>
            <NavLink end className={navClass} to={OWNER_ADMINISTRATORS_PATH}>
              <Users size={17} aria-hidden="true" />
              Administrators
            </NavLink>
          </li>
        </>
      }
    >
      <Outlet context={setOrganization} />
    </DashboardLayout>
  )
}
