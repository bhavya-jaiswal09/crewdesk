import { ArrowRight, ChevronDown } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function AccountSetup() {
  return (
    <section
      className="paper-section bg-white"
      id="access"
      aria-labelledby="access-title"
    >
      <div className="wrap access-layout">
        <div>
          <p className="section-label">Account setup</p>
          <h2 id="access-title">Join your crew’s workspace.</h2>
          <p>
            Once your account has been created, use your work email and password
            to sign in.
          </p>
          <Link className="action primary" to="/login">
            Sign in <ArrowRight size={16} />
          </Link>
        </div>
        <div className="landing-questions">
          <details>
            <summary>
              Who creates my account?{' '}
              <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <p>
              Your organization admin sets up your employee account. If you’re
              an organization admin, ask your CrewDesk platform owner for
              access.
            </p>
          </details>
          <details>
            <summary>
              What if my account is inactive?{' '}
              <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <p>
              Contact the person who manages your CrewDesk account. For
              employees, that’s usually your organization admin.
            </p>
          </details>
          <details>
            <summary>
              Can I start a new organization?{' '}
              <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <p>
              A CrewDesk platform owner creates the organization and provisions
              its admin. <Link to="/signup">See how to get access.</Link>
            </p>
          </details>
        </div>
      </div>
    </section>
  )
}
