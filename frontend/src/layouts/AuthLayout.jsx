import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import Brand from '../components/common/Brand'

export default function AuthLayout({ children, banner, footer }) {
  return (
    <main className="auth-layout grid min-h-svh">
      {banner ?? (
        <aside className="auth-aside flex flex-col justify-between bg-brand-sand">
          <Brand />
          <p>
            Good work takes <em>a crew.</em>
          </p>
        </aside>
      )}
      <section className="auth-main grid justify-items-start">
        <Link className="inline-flex items-center gap-2 text-sm" to="/">
          <ArrowLeft size={16} /> Home
        </Link>
        <div className="auth-content m-auto">{children}</div>
        {footer}
      </section>
    </main>
  )
}
