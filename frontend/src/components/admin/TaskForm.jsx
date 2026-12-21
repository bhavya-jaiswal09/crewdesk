import { useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import Modal from '../common/Modal'
import {
  fetchEmployees,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'

function saveError(error) {
  const { status, data } = error.response ?? {}
  if (status === 401 || status === 403)
    return 'Your session does not allow this change.'
  if (status === 404)
    return 'The task, team or employee is no longer available.'
  if (status === 409) {
    if (
      data?.message === 'Team is inactive' ||
      data?.message === 'Employee is inactive'
    ) {
      return 'Select an active team and an active employee for the assignment.'
    }
    if (data?.message === 'Employee does not belong to the selected team') {
      return 'The employee no longer belongs to this team. To reopen historical work, choose a valid assignment.'
    }
    return 'The assignment conflicts with the current team or employee. Review the assignment and try again.'
  }
  if (status === 400) {
    if (data?.message === 'Invalid title')
      return 'Enter a title between 1 and 100 characters.'
    if (data?.message === 'Invalid description')
      return 'Enter a description between 1 and 300 characters.'
    return 'Check the task fields and assignment, then try again.'
  }
  return 'Could not save the task. Try again.'
}

export default function TaskForm({
  task,
  teams,
  teamName,
  employeeName,
  onEmployeesLoaded,
  onSave,
  onClose,
}) {
  const dispatch = useDispatch()
  const submitting = useRef(false)
  const hasAssignment = Boolean(task?.teamId && task?.assignedTo)
  const [changeAssignment, setChangeAssignment] = useState(!hasAssignment)
  const [teamId, setTeamId] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const activeTeams = teams.filter((team) => team.isActive)
  const currentResult = result?.teamId === teamId ? result : null
  const eligibleEmployees =
    currentResult?.employees?.filter((employee) => employee.isActive) ?? []
  const assignmentReady =
    !changeAssignment ||
    (activeTeams.some((team) => team._id === teamId) &&
      eligibleEmployees.some((employee) => employee._id === employeeId))

  useEffect(() => {
    if (!changeAssignment || !teamId) return
    const controller = new AbortController()

    async function loadEmployees() {
      try {
        const employees = await fetchEmployees(teamId, controller.signal)
        if (controller.signal.aborted) return
        setResult({ teamId, employees })
        onEmployeesLoaded(employees)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setResult({ teamId, error: true })
        recheckSession(requestError, dispatch)
      }
    }

    loadEmployees()
    return () => controller.abort()
  }, [changeAssignment, teamId, attempt, dispatch, onEmployeesLoaded])

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current || !assignmentReady) return
    const fields = new FormData(event.currentTarget)
    const title = fields.get('title').trim()
    const description = fields.get('description').trim()
    if (
      !title ||
      title.length > 100 ||
      !description ||
      description.length > 300
    ) {
      setError(
        'Enter a title of up to 100 characters and a description of up to 300 characters.',
      )
      return
    }
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      await onSave({
        title,
        description,
        status: fields.get('status'),
        priority: fields.get('priority'),
        teamId: changeAssignment ? teamId : task.teamId,
        assignedTo: changeAssignment ? employeeId : task.assignedTo,
      })
    } catch (requestError) {
      setError(saveError(requestError))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      title={task ? 'Edit task' : 'Create task'}
      busy={saving}
      onClose={onClose}
    >
      <form className="grid gap-4" onSubmit={handleSubmit}>
        <fieldset className="grid gap-4" disabled={saving}>
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="task-title">
              Task title
            </label>
            <input
              id="task-title"
              name="title"
              className="rounded border border-(--rule) px-3 py-2"
              defaultValue={task?.title}
              required
            />
          </div>
          <div className="grid gap-1">
            <label className="text-sm font-semibold" htmlFor="task-description">
              Description
            </label>
            <textarea
              id="task-description"
              name="description"
              className="rounded border border-(--rule) px-3 py-2"
              rows={3}
              defaultValue={task?.description}
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <label className="text-sm font-semibold" htmlFor="task-status">
                Status
              </label>
              <select
                id="task-status"
                name="status"
                className="rounded border border-(--rule) bg-white px-3 py-2"
                defaultValue={task?.status ?? 'todo'}
              >
                {Object.entries(TASK_STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <label className="text-sm font-semibold" htmlFor="task-priority">
                Priority
              </label>
              <select
                id="task-priority"
                name="priority"
                className="rounded border border-(--rule) bg-white px-3 py-2"
                defaultValue={task?.priority ?? 'medium'}
              >
                {Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {task && (
            <div className="grid gap-2 text-sm">
              <p className="wrap-anywhere text-(--muted)">
                Current assignment: {teamName} / {employeeName}
              </p>
              {hasAssignment ? (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={changeAssignment}
                    onChange={(event) =>
                      setChangeAssignment(event.target.checked)
                    }
                  />
                  Change assignment
                </label>
              ) : (
                <p className="text-(--muted)">
                  Choose an assignment before saving this legacy task.
                </p>
              )}
            </div>
          )}

          {changeAssignment && (
            <div className="grid gap-3">
              <div className="grid gap-1">
                <label className="text-sm font-semibold" htmlFor="task-team">
                  Team
                </label>
                <select
                  id="task-team"
                  className="rounded border border-(--rule) bg-white px-3 py-2"
                  value={teamId}
                  required
                  onChange={(event) => {
                    setTeamId(event.target.value)
                    setEmployeeId('')
                    setResult(null)
                  }}
                >
                  <option value="" disabled>
                    Select an active team
                  </option>
                  {activeTeams.map((team) => (
                    <option key={team._id} value={team._id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </div>
              {!activeTeams.length && (
                <p className="text-sm text-(--muted)">
                  No active teams are available.
                </p>
              )}
              {teamId && (
                <div className="grid gap-1">
                  <label
                    className="text-sm font-semibold"
                    htmlFor="task-employee"
                  >
                    Assigned employee
                  </label>
                  <select
                    id="task-employee"
                    className="rounded border border-(--rule) bg-white px-3 py-2"
                    value={employeeId}
                    onChange={(event) => setEmployeeId(event.target.value)}
                    disabled={!eligibleEmployees.length}
                    required
                  >
                    <option value="" disabled>
                      Select an active employee
                    </option>
                    {eligibleEmployees.map((employee) => (
                      <option key={employee._id} value={employee._id}>
                        {employee.name} ({employee.email})
                      </option>
                    ))}
                  </select>
                  {!currentResult && (
                    <p className="text-sm text-(--muted)" role="status">
                      Loading employees…
                    </p>
                  )}
                  {currentResult?.error && (
                    <div>
                      <p className="form-error" role="alert">
                        Could not load employees for this team.
                      </p>
                      <button
                        type="button"
                        className="action secondary mt-2"
                        onClick={() => {
                          setResult(null)
                          setAttempt((current) => current + 1)
                        }}
                      >
                        Retry employees
                      </button>
                    </div>
                  )}
                  {currentResult?.employees && !eligibleEmployees.length && (
                    <p className="text-sm text-(--muted)">
                      No active employees on this team.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </fieldset>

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
          <button
            type="submit"
            className="action primary"
            disabled={saving || !assignmentReady}
          >
            {saving ? 'Saving…' : task ? 'Save changes' : 'Create task'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
