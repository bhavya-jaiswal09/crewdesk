import { useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import SessionStatus from '../common/SessionStatus'
import { signIn } from '../../store/sessionSlice'

export default function LoginForm() {
  const dispatch = useDispatch()
  const { status, error } = useSelector((state) => state.session)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const signingIn = status === 'signingIn'

  function handleSubmit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    dispatch(
      signIn({
        email: fields.get('email').trim(),
        password: fields.get('password'),
      }),
    )
  }

  if (status !== 'guest' && !signingIn) {
    return <SessionStatus status={status} />
  }

  return (
    <form
      className="auth-form grid gap-2"
      onSubmit={handleSubmit}
      aria-busy={signingIn}
    >
      <label htmlFor="email">Work email</label>
      <input
        id="email"
        className="w-full bg-white"
        name="email"
        type="email"
        placeholder="you@company.com"
        autoComplete="username"
        required
        disabled={signingIn}
      />
      <label htmlFor="password">Password</label>
      <div className="password-input relative">
        <input
          id="password"
          className="w-full bg-white"
          name="password"
          type={passwordVisible ? 'text' : 'password'}
          autoComplete="current-password"
          required
          disabled={signingIn}
        />
        <button
          type="button"
          className="absolute top-1/2 right-1 grid -translate-y-1/2 place-items-center"
          aria-label={passwordVisible ? 'Hide password' : 'Show password'}
          aria-controls="password"
          onClick={() => setPasswordVisible((current) => !current)}
        >
          {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button className="action primary auth-submit" disabled={signingIn}>
        {signingIn ? 'Signing in…' : 'Sign in'} <ArrowRight size={16} />
      </button>
    </form>
  )
}
