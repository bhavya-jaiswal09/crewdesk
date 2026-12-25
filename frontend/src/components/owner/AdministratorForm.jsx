import { Eye, EyeOff } from 'lucide-react'
import { useRef, useState } from 'react'
import Modal from '../common/Modal'

const PASSWORD_GUIDANCE =
  'Use at least 8 characters with an uppercase letter, a lowercase letter, a number, and a symbol.'
const PASSWORD_SYMBOL = /[-#!$@£%^&*()_+|~=`{}[\]:";'<>?,./\\ ]/

function creationError(error) {
  const { status, data } = error.response ?? {}
  const message = typeof data?.message === 'string' ? data.message : ''

  if (status === 409 || message.includes('E11000'))
    return 'That email address is already in use.'
  // Some backend validation messages echo the credential that failed.
  if (
    message === 'Password does not meet strength requirements' ||
    message.endsWith('is a strong password')
  )
    return PASSWORD_GUIDANCE
  if (message === 'Invalid email' || message.endsWith('is not a valid email'))
    return 'Enter a valid email address.'
  if (/invalid name/i.test(message))
    return 'Enter a name between 2 and 20 characters.'
  if (status === 404) return 'The organization is no longer available.'
  if (status === 401 || status === 403)
    return 'You no longer have permission to add administrators.'
  return 'Could not add the administrator. Try again.'
}

export default function AdministratorForm({
  organization,
  organizations = [],
  onCreate,
  onCreated,
  onClose,
}) {
  const submitting = useRef(false)
  const [saving, setSaving] = useState(false)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [error, setError] = useState('')
  const [organizationId, setOrganizationId] = useState('')
  const selectedOrganization = organization ?? organizations.find((item) => item._id === organizationId)

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current) return

    const form = event.currentTarget
    const fields = new FormData(form)
    const name = fields.get('name').trim()
    const email = fields.get('email').trim()
    const password = fields.get('password')

    if (!selectedOrganization) {
      setError('Select an organization.')
      return
    }

    if (name.length < 2 || name.length > 20) {
      setError('Enter a name between 2 and 20 characters.')
      return
    }

    if (
      password.length < 8 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) ||
      !PASSWORD_SYMBOL.test(password)
    ) {
      setError(PASSWORD_GUIDANCE)
      return
    }

    submitting.current = true
    setSaving(true)
    setError('')
    try {
      await onCreate({ name, email, password }, selectedOrganization._id)
      form.reset()
      onCreated()
    } catch (requestError) {
      setError(creationError(requestError))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal title="Add administrator" busy={saving} onClose={onClose}>
      {selectedOrganization && (
        <p className="mb-4 wrap-anywhere text-sm text-(--muted)">
          The account will belong to {selectedOrganization.name} and start{' '}
          {selectedOrganization.isActive ? 'active' : 'inactive'}.
        </p>
      )}
      <form onSubmit={handleSubmit} className="grid gap-4">
        <fieldset disabled={saving} className="grid gap-4">
          {!organization && (
            <label className="grid gap-1 text-sm font-semibold">
              Organization
              <select
                className="rounded border border-(--rule) bg-white px-3 py-2"
                value={organizationId}
                onChange={(event) => setOrganizationId(event.target.value)}
                required
              >
                <option value="">Select an organization</option>
                {organizations.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name}{!item.isActive && ' (inactive)'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid gap-1">
            <label
              htmlFor="administrator-name"
              className="text-sm font-semibold"
            >
              Name
            </label>
            <input
              id="administrator-name"
              name="name"
              autoComplete="off"
              className="w-full rounded border border-(--rule) px-3 py-2"
              required
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="administrator-email"
              className="text-sm font-semibold"
            >
              Email address
            </label>
            <input
              id="administrator-email"
              name="email"
              type="email"
              autoComplete="off"
              className="w-full rounded border border-(--rule) px-3 py-2"
              required
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="administrator-password"
              className="text-sm font-semibold"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="administrator-password"
                name="password"
                type={passwordVisible ? 'text' : 'password'}
                autoComplete="new-password"
                aria-describedby="administrator-password-guidance"
                className="w-full rounded border border-(--rule) py-2 pr-11 pl-3"
                required
              />
              <button
                className="absolute inset-y-0 right-0 grid w-11 place-items-center"
                type="button"
                aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                aria-controls="administrator-password"
                onClick={() => setPasswordVisible((visible) => !visible)}
              >
                {passwordVisible ? (
                  <EyeOff size={17} aria-hidden="true" />
                ) : (
                  <Eye size={17} aria-hidden="true" />
                )}
              </button>
            </div>
            <p
              id="administrator-password-guidance"
              className="text-xs text-(--muted)"
            >
              {PASSWORD_GUIDANCE}
            </p>
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="action secondary"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="action primary" disabled={saving}>
            {saving ? 'Adding…' : 'Add administrator'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
