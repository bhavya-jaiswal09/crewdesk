import { Link } from 'react-router-dom'
import Brand from '../common/Brand'

export default function Footer() {
  return (
    <footer className="landing-footer">
      <div className="wrap footer-content grid">
        <div className="footer-about">
          <Brand />
          <p>
            CrewDesk helps organizations organize teams, assign tasks, and track
            progress in one workspace.
          </p>
        </div>
        <nav
          className="footer-links flex flex-col items-start"
          aria-labelledby="footer-explore"
        >
          <h2 id="footer-explore" className="section-label">
            Explore
          </h2>
          <a href="#workspace">Workspace preview</a>
          <a href="#roles">How it works</a>
        </nav>
        <nav
          className="footer-links flex flex-col items-start"
          aria-labelledby="footer-account"
        >
          <h2 id="footer-account" className="section-label">
            Account
          </h2>
          <Link to="/login">Sign in</Link>
          <Link to="/signup">Account setup</Link>
          <a href="#access">Account questions</a>
        </nav>
      </div>
      <div className="footer-copyright">
        <p className="wrap">
          <small>
            © {new Date().getFullYear()} CrewDesk. All rights reserved.
          </small>
        </p>
      </div>
    </footer>
  )
}
