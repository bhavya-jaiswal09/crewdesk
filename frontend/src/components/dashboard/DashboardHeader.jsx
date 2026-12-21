import { ChevronRight, Menu, X } from 'lucide-react'

export default function DashboardHeader({
  profile,
  roleLabel,
  sectionTitle,
  pageTitle,
  sidebarOpen,
  onToggleSidebar,
}) {
  return (
    <header className="flex min-h-18 items-center justify-between gap-4 border-b border-(--rule) bg-white px-5 py-3 sm:px-8 lg:col-start-2 lg:px-10">
      <div className="flex min-w-0 items-center gap-3">
        <button
          className="grid size-11 shrink-0 place-items-center rounded border border-(--rule) hover:bg-brand-cream lg:hidden"
          type="button"
          aria-label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={sidebarOpen}
          aria-controls="dashboard-sidebar"
          onClick={onToggleSidebar}
        >
          {sidebarOpen ? (
            <X size={20} aria-hidden="true" />
          ) : (
            <Menu size={20} aria-hidden="true" />
          )}
        </button>

        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
            <li className="text-(--muted)">{sectionTitle}</li>
            <li
              className="flex min-w-0 items-center gap-2 font-semibold"
              aria-current="page"
            >
              <ChevronRight size={14} className="shrink-0" aria-hidden="true" />
              <span className="wrap-anywhere">{pageTitle}</span>
            </li>
          </ol>
        </nav>
      </div>

      <div className="min-w-0 text-right text-sm">
        <p className="font-semibold wrap-break-word">{profile.name}</p>
        <p className="hidden text-xs text-(--muted) sm:block">{roleLabel}</p>
      </div>
    </header>
  )
}
