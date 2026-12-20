import { useDispatch, useSelector } from 'react-redux'
import AuthLayout from '../layouts/AuthLayout'
import SessionStatus from '../components/common/SessionStatus'
import { signOut } from '../store/sessionSlice'

const ROLE_LABELS = {
  owner: 'Platform owner',
  admin: 'Organization admin',
  employee: 'Employee',
}

export default function WorkspacePage() {
  const dispatch = useDispatch()
  const { status, profile, error, signingOut } = useSelector(
    (state) => state.session,
  )

  return (
    <AuthLayout>
      {profile ? (
        <>
          <p className="section-label">{ROLE_LABELS[profile.role]}</p>
          <h1>
            {profile.isActive
              ? `Welcome, ${profile.name}.`
              : 'Account inactive.'}
          </h1>
          <p className="auth-intro">
            {profile.isActive
              ? profile.email
              : 'Contact the person who manages your account to restore access.'}
          </p>
          {profile.isActive && (
            <p className="mb-5">
              You’re signed in. The workspace dashboard is pending.
            </p>
          )}
          {error && (
            <p className="form-error mb-4" role="alert">
              {error}
            </p>
          )}
          <button
            className="action primary"
            onClick={() => dispatch(signOut())}
            disabled={signingOut}
          >
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </>
      ) : (
        <SessionStatus status={status} />
      )}
    </AuthLayout>
  )
}
