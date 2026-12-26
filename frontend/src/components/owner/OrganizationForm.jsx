import { useRef, useState } from 'react'
import Modal from '../common/Modal'

export default function OrganizationForm({ organization, onSave, onClose }) {
  const [name, setName] = useState(organization?.name ?? '')
  const [isActive, setIsActive] = useState(organization?.isActive ?? true)
  const [confirmingDeactivation, setConfirmingDeactivation] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const editing = Boolean(organization)

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current) return

    const trimmedName = name.trim()
    if (!trimmedName || trimmedName.length > 100) {
      setError('Enter an organization name between 1 and 100 characters.')
      return
    }

    setError('')
    if (organization?.isActive && !isActive && !confirmingDeactivation) {
      setConfirmingDeactivation(true)
      return
    }

    submitting.current = true
    setSaving(true)
    try {
      await onSave({ name: trimmedName, isActive })
    } catch (requestError) {
      const message = requestError.response?.data?.message
      setError(
        requestError.response?.status === 409 || message?.includes('E11000')
          ? 'An organization with that name already exists.'
          : message || 'Could not save the organization. Try again.',
      )
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      title={editing ? 'Edit organization' : 'Create organization'}
      onClose={onClose}
      busy={saving}
    >
      <form onSubmit={handleSubmit} className="grid gap-4">
        <fieldset
          className="grid gap-4"
          disabled={saving || confirmingDeactivation}
        >
          <div className="grid gap-1">
            <label
              htmlFor="organization-name"
              className="text-sm font-semibold"
            >
              Organization name
            </label>
            <input
              id="organization-name"
              className="w-full rounded border border-(--rule) px-3 py-2"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="organization-status"
              className="text-sm font-semibold"
            >
              Status
            </label>
            <select
              id="organization-status"
              className="w-full rounded border border-(--rule) bg-white px-3 py-2"
              value={isActive ? 'active' : 'inactive'}
              onChange={(event) => setIsActive(event.target.value === 'active')}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </fieldset>

        {confirmingDeactivation && (
          <p
            role="status"
            className="rounded border border-(--rule) bg-brand-cream p-3 text-sm"
          >
            Confirm that you want to deactivate {organization.name}.
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            className="action secondary"
            type="button"
            disabled={saving}
            onClick={() => {
              if (confirmingDeactivation) setConfirmingDeactivation(false)
              else onClose()
            }}
          >
            {confirmingDeactivation ? 'Back' : 'Cancel'}
          </button>
          <button className="action primary" type="submit" disabled={saving}>
            {saving
              ? 'Saving…'
              : confirmingDeactivation
                ? 'Deactivate organization'
                : editing
                  ? 'Save changes'
                  : 'Create organization'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
