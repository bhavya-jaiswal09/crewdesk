import { LogOut } from 'lucide-react'
import Brand from '../common/Brand'

export default function Sidebar({
  sectionTitle,
  profile,
  error,
  signingOut,
  onSignOut,
  children,
}) {
  return (
    <aside className="flex h-full max-h-[calc(100svh-4.5rem)] flex-col gap-8 overflow-y-auto bg-brand-navy lg:max-h-none px-5 py-6 text-brand-cream [&_:focus-visible]:outline-blue-200!">
      <Brand />

      <nav aria-labelledby="dashboard-nav-title">
        <p
          id="dashboard-nav-title"
          className="mb-3 px-3 text-xs font-semibold text-blue-200"
        >
          {sectionTitle}
        </p>
        <ul className="grid gap-1">{children}</ul>
      </nav>

      <div className="mt-auto border-t border-white/20 pt-5">
        <p className="font-semibold wrap-break-word">{profile.name}</p>
        <p className="mt-1 text-sm text-blue-100 wrap-break-word">
          {profile.email}
        </p>
        <button
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded border border-white/30 px-3 text-sm font-medium hover:bg-white/10"
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
        >
          <LogOut size={16} aria-hidden="true" />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
        {error && (
          <p className="mt-3 text-sm text-red-200" role="alert">
            {error}
          </p>
        )}
      </div>
    </aside>
  )
}
