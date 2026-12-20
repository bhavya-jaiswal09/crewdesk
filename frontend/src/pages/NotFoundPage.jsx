import { Link } from 'react-router-dom'
import AuthLayout from '../layouts/AuthLayout'

export default function NotFoundPage() {
  return (
    <AuthLayout>
      <h1>Page not found.</h1>
      <Link className="action secondary mt-4" to="/">
        Return to CrewDesk
      </Link>
    </AuthLayout>
  )
}
