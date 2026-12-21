import { useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import DashboardHeader from '../components/dashboard/DashboardHeader'
import Sidebar from '../components/dashboard/Sidebar'
import { signOut } from '../store/sessionSlice'

export default function DashboardLayout({
  profile,
  roleLabel,
  sectionTitle,
  pageTitle,
  navigation,
  children,
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const dispatch = useDispatch()
  const { signingOut, error } = useSelector((state) => state.session)

  return (
    <div className="min-h-svh bg-brand-cream lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <DashboardHeader
        profile={profile}
        roleLabel={roleLabel}
        sectionTitle={sectionTitle}
        pageTitle={pageTitle}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
      />

      <div
        id="dashboard-sidebar"
        className={`${sidebarOpen ? 'block' : 'hidden'} lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:block lg:sticky lg:top-0 lg:h-svh lg:self-start`}
      >
        <Sidebar
          sectionTitle={sectionTitle}
          profile={profile}
          error={error}
          signingOut={signingOut}
          onSignOut={() => dispatch(signOut())}
        >
          {navigation}
        </Sidebar>
      </div>

      <main className="min-w-0 px-5 py-9 sm:px-8 lg:col-start-2 lg:px-10 lg:py-12">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  )
}
