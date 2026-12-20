import { useSelector } from 'react-redux'
import { Link, Navigate } from 'react-router-dom'
import LoginBanner from '../components/auth/LoginBanner'
import LoginForm from '../components/auth/LoginForm'
import AuthLayout from '../layouts/AuthLayout'
import { ROLE_DESTINATIONS } from '../routes/roleDestinations'

export default function LoginPage() {
  const profile = useSelector((state) => state.session.profile)

  if (profile) {
    return <Navigate replace to={ROLE_DESTINATIONS[profile.role]} />
  }

  return (
    <AuthLayout
      banner={<LoginBanner />}
      footer={
        <p className="text-sm">
          Need an account?{' '}
          <Link className="underline underline-offset-4" to="/signup">
            Get workspace access
          </Link>
        </p>
      }
    >
      <h1>Welcome back.</h1>
      <p className="auth-intro">Sign in with your CrewDesk account.</p>
      <LoginForm />
    </AuthLayout>
  )
}
