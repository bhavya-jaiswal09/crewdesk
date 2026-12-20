import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import Brand from '../common/Brand'

export default function Navbar() {
  return (
    <header className="wrap landing-nav flex items-center">
      <Brand />
      <nav
        aria-label="Main navigation"
        className="landing-nav-links flex items-center"
      >
        <a href="#workspace">Workspace</a>
        <a href="#roles">How it works</a>
      </nav>
      <div className="nav-actions ml-auto flex items-center">
        <Link to="/login">Sign in</Link>
        <Link className="action primary" to="/signup">
          Get access <ArrowRight size={15} />
        </Link>
      </div>
    </header>
  )
}
