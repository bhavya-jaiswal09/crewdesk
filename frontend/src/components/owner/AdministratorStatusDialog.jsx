import { useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import Modal from '../common/Modal'
import { activateAdministrator, deactivateAdministrator } from '../../services/ownerService'
import { recheckSession } from '../../store/sessionSlice'

export default function AdministratorStatusDialog({ administrator, onClose, onSaved }) {
  const dispatch = useDispatch()
  const submitting = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const action = administrator.isActive ? 'Deactivate' : 'Activate'

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    setError('')

    try {
      if (administrator.isActive)
        await deactivateAdministrator(administrator._id)
      else await activateAdministrator(administrator._id)
      onSaved(
        administrator.isActive
          ? 'Administrator deactivated.'
          : 'Administrator activated.',
      )
    } catch (requestError) {
      recheckSession(requestError, dispatch)
      setError('Could not change the account status. Try again.')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal title={`${action} administrator`} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <p className="wrap-anywhere text-sm text-(--muted)">
          {action} the account for {administrator.name} ({administrator.email})?
        </p>
        {error && (
          <p role="alert" className="form-error mt-3">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="action secondary"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="action primary" disabled={saving}>
            {saving ? 'Saving…' : `${action} administrator`}
          </button>
        </div>
      </form>
    </Modal>
  )
}
