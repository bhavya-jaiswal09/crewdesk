import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import AuthLayout from '../layouts/AuthLayout'

export default function SignupPage() {
  return (
    <AuthLayout
      footer={
        <p className="text-sm">
          Already have an account?{' '}
          <Link className="underline underline-offset-4" to="/login">
            Sign in
          </Link>
        </p>
      }
    >
      <h1>Get workspace access.</h1>
      <p className="auth-intro">
        Your CrewDesk account is set up by the person who manages your
        workspace.
      </p>
      <dl className="access-roles">
        <div>
          <dt>Joining as an employee?</dt>
          <dd>Ask your organization admin to create an account for you.</dd>
        </div>
        <div>
          <dt>Setting up an organization?</dt>
          <dd>
            Ask your CrewDesk platform owner to set up the organization and your
            admin account.
          </dd>
        </div>
      </dl>
      <Link className="action primary" to="/login">
        Sign in with your account <ArrowRight size={16} />
      </Link>
    </AuthLayout>
  )
}
