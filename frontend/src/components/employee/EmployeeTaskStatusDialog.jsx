import { useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import TaskStatus from '../admin/TaskStatus'
import Modal from '../common/Modal'
import { TASK_STATUS_LABELS } from '../../services/adminService'
import { updateEmployeeTaskStatus } from '../../services/employeeService'
import { recheckSession } from '../../store/sessionSlice'

function statusError(error) {
  const { status, data } = error.response ?? {}
  if (status === 404)
    return 'This task is no longer assigned to you or has been removed.'
  if (status === 401 || status === 403)
    return 'Your session does not allow this change.'
  if (status === 409) {
    if (
      data?.message ===
      'An administrator must reassign this task before it can be reopened'
    ) {
      return 'An administrator must reassign this task before you can reopen it.'
    }
    return 'The status conflicts with the current task assignment. Try again.'
  }
  if (status === 400 && data?.message === 'Invalid Status')
    return 'Select a valid task status.'
  return 'Could not confirm the status update. Try again.'
}

export default function EmployeeTaskStatusDialog({
  task,
  onSaved,
  onUnavailable,
  onClose,
}) {
  const dispatch = useDispatch()
  const submitting = useRef(false)
  const [status, setStatus] = useState(task.status)
  const [saving, setSaving] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState('')
  const canSave =
    !unavailable &&
    Object.hasOwn(TASK_STATUS_LABELS, status) &&
    status !== task.status

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current || !canSave) return

    submitting.current = true
    setSaving(true)
    setError('')
    try {
      const updated = await updateEmployeeTaskStatus(task._id, status)
      onSaved(updated)
    } catch (requestError) {
      setError(statusError(requestError))
      if (requestError.response?.status === 404) {
        setUnavailable(true)
        onUnavailable()
      }
      recheckSession(requestError, dispatch)
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal title="Update task status" busy={saving} onClose={onClose}>
      <form className="grid gap-4" onSubmit={handleSubmit}>
        <div>
          <p className="wrap-anywhere text-sm font-semibold">{task.title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-(--muted)">Current status</span>
            <TaskStatus status={task.status} />
          </p>
        </div>
        <div className="grid gap-1">
          <label
            className="text-sm font-semibold"
            htmlFor="employee-task-status"
          >
            New status
          </label>
          <select
            id="employee-task-status"
            className="rounded border border-(--rule) bg-white px-3 py-2"
            value={status}
            disabled={saving || unavailable}
            onChange={(event) => {
              setStatus(event.target.value)
              setError('')
            }}
          >
            {Object.entries(TASK_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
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
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="action primary"
            type="submit"
            disabled={saving || !canSave}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
