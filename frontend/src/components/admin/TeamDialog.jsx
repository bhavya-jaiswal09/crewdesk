import { useRef, useState } from 'react'
import Modal from '../common/Modal'

const LABELS = {
  create: 'Create team',
  rename: 'Rename team',
  deactivate: 'Deactivate team',
  reactivate: 'Reactivate team',
}

export default function TeamDialog({ action, team, onSave, onClose }) {
  const [name, setName] = useState(team?.name ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const editingName = action === 'create' || action === 'rename'
  const title = LABELS[action]

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current) return

    const teamName = name.trim()
    if (editingName && (!teamName || teamName.length > 50)) {
      setError('Enter a team name between 1 and 50 characters.')
      return
    }

    submitting.current = true
    setSaving(true)
    setError('')
    try {
      await onSave(teamName)
    } catch (requestError) {
      const { status, data } = requestError.response ?? {}
      if (
        status === 409 ||
        (typeof data?.message === 'string' && data.message.includes('E11000'))
      ) {
        setError('A team with that name already exists in your organization.')
      } else if (status === 404) {
        setError('This team is no longer available.')
      } else if (status === 400 && editingName) {
        setError(
          data?.message === 'Name is Invalid' ||
            data?.message === 'Invalid name'
            ? 'Enter a team name between 1 and 50 characters.'
            : 'Could not save the team. Try again.',
        )
      } else {
        setError('Could not save the team. Try again.')
      }
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal title={title} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit} className="grid gap-4">
        {editingName ? (
          <div className="grid gap-1">
            <label htmlFor="team-name" className="text-sm font-semibold">
              Team name
            </label>
            <input
              id="team-name"
              className="w-full rounded border border-(--rule) px-3 py-2"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              disabled={saving}
            />
          </div>
        ) : (
          <p className="wrap-anywhere text-sm text-(--muted)">
            {action === 'deactivate' ? (
              <>
                Deactivate <strong>{team.name}</strong>? Existing employees and
                tasks will stay with the team.
              </>
            ) : (
              <>
                Reactivate <strong>{team.name}</strong> so it can receive new
                assignments?
              </>
            )}
          </p>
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
            onClick={onClose}
            disabled={saving}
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
