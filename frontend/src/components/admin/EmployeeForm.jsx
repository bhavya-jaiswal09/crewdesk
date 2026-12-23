import { Eye, EyeOff } from 'lucide-react'
import { useRef, useState } from 'react'
import Modal from '../common/Modal'

const PASSWORD_GUIDANCE =
  'Use at least 8 characters with an uppercase letter, a lowercase letter, a number, and a symbol.'
const PASSWORD_SYMBOL = /[-#!$@£%^&*()_+|~=`{}[\]:";'<>?,./\\ ]/
const titles = {
  create: 'Add employee',
  transfer: 'Transfer employee',
  deactivate: 'Deactivate employee',
  reactivate: 'Reactivate employee',
}

function errorMessage(error, action) {
  const { status, data } = error.response ?? {}
  const message = data?.message
  if (status === 401 || status === 403)
    return 'Your session does not allow this action.'
  if (status === 404)
    return 'The employee or selected team is no longer available.'
  if (status === 409) {
    if (action === 'transfer' && /unfinished tasks/i.test(message)) {
      return 'Complete or reassign the employee’s unfinished tasks before transferring them.'
    }
    if (/team is inactive/i.test(message))
      return 'Select an active destination team.'
    if (
      action === 'create' &&
      /email address is already in use/i.test(message)
    ) {
      return 'That email address is already in use.'
    }
    return 'This change conflicts with the current employee or team status. Try again.'
  }
  if (status === 400 && action === 'create') {
    if (message === 'Invalid name')
      return 'Enter a name between 2 and 20 characters.'
    if (message === 'Invalid Email') return 'Enter a valid email address.'
    if (message === 'Please enter a strong password') return PASSWORD_GUIDANCE
  }
  return 'Could not save the employee change. Try again.'
}

export default function EmployeeForm({
  action,
  employee,
  teams,
  selectedTeam,
  onSave,
  onClose,
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const submitting = useRef(false)
  const creating = action === 'create'
  const transferring = action === 'transfer'
  const selectsTeam = creating || transferring
  const title = titles[action]
  const defaultTeam =
    creating && selectedTeam && teams.some((team) => team._id === selectedTeam._id)
      ? selectedTeam._id
      : ''

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current) return

    const form = event.currentTarget
    const fields = new FormData(form)
    const teamId = fields.get('teamId')
    if (selectsTeam && !teams.some((team) => team._id === teamId)) {
      setError('Select an active team.')
      return
    }

    const values = selectsTeam ? { teamId } : {}
    if (creating) {
      const name = fields.get('name').trim()
      const password = fields.get('password')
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

      Object.assign(values, {
        name,
        email: fields.get('email').trim(),
        password,
      })
    }

    submitting.current = true
    setSaving(true)
    setError('')
    try {
      await onSave(values)
      form.reset()
    } catch (requestError) {
      setError(errorMessage(requestError, action))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal title={title} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit} className="grid gap-4">
        {employee && (
          <p className="wrap-anywhere text-sm text-(--muted)">
            {transferring ? (
              <>
                Transfer <strong>{employee.name}</strong> from{' '}
                {employee.teamName ?? 'the current team'}. Completed tasks stay with their original
                team.
              </>
            ) : (
              <>
                {action === 'deactivate' ? 'Deactivate' : 'Reactivate'} the
                account for <strong>{employee.name}</strong>?
              </>
            )}
          </p>
        )}

        {selectsTeam && (
          <fieldset className="grid gap-4" disabled={saving}>
            {creating && (
              <>
                <div className="grid gap-1">
                  <label
                    htmlFor="employee-name"
                    className="text-sm font-semibold"
                  >
                    Name
                  </label>
                  <input
                    id="employee-name"
                    name="name"
                    className="rounded border border-(--rule) px-3 py-2"
                    required
                  />
                </div>
                <div className="grid gap-1">
                  <label
                    htmlFor="employee-email"
                    className="text-sm font-semibold"
                  >
                    Email address
                  </label>
                  <input
                    id="employee-email"
                    name="email"
                    type="email"
                    className="rounded border border-(--rule) px-3 py-2"
                    required
                  />
                </div>
                <div className="grid gap-1">
                  <label
                    htmlFor="employee-password"
                    className="text-sm font-semibold"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="employee-password"
                      name="password"
                      type={passwordVisible ? 'text' : 'password'}
                      autoComplete="new-password"
                      aria-describedby="employee-password-guidance"
                      className="w-full rounded border border-(--rule) py-2 pr-11 pl-3"
                      required
                    />
                    <button
                      type="button"
                      className="absolute inset-y-0 right-0 grid w-11 place-items-center"
                      aria-label={
                        passwordVisible ? 'Hide password' : 'Show password'
                      }
                      aria-controls="employee-password"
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
                    className="text-xs text-(--muted)"
                    id="employee-password-guidance"
                  >
                    {PASSWORD_GUIDANCE}
                  </p>
                </div>
              </>
            )}
            <div className="grid gap-1">
              <label htmlFor="employee-team" className="text-sm font-semibold">
                {transferring ? 'Destination team' : 'Team'}
              </label>
              <select
                id="employee-team"
                name="teamId"
                defaultValue={defaultTeam}
                className="rounded border border-(--rule) bg-white px-3 py-2"
                required
              >
                <option value="" disabled>
                  Select a team
                </option>
                {teams.map((team) => (
                  <option key={team._id} value={team._id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
        )}

        {error && (
          <p className="form-error" role="alert">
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
            {saving ? 'Saving…' : title}
          </button>
        </div>
      </form>
    </Modal>
  )
}
