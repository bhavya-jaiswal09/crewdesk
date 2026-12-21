import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import TaskStatus from '../admin/TaskStatus'
import Modal from '../common/Modal'
import { TASK_PRIORITY_LABELS } from '../../services/adminService'
import { fetchEmployeeTask } from '../../services/employeeService'
import { recheckSession } from '../../store/sessionSlice'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime())
    ? dateFormat.format(date)
    : 'Unavailable'
}

export default function EmployeeTaskDetails({ taskId, title, onClose }) {
  const dispatch = useDispatch()
  const [task, setTask] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    async function loadDetails() {
      try {
        const data = await fetchEmployeeTask(taskId, controller.signal)
        if (!controller.signal.aborted) setTask(data)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setError(
          requestError.response?.status === 404
            ? 'This task is no longer available to you.'
            : 'Could not load the task details.',
        )
        recheckSession(requestError, dispatch)
      }
    }

    loadDetails()
    return () => controller.abort()
  }, [taskId, attempt, dispatch])

  return (
    <Modal title={task?.title ?? title} onClose={onClose}>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : task === null ? (
        <p className="text-sm text-(--muted)" role="status">
          Loading task details…
        </p>
      ) : (
        <>
          <h3 className="mb-1 text-sm font-semibold">Description</h3>
          <p className="mb-5 wrap-anywhere whitespace-pre-wrap text-sm">
            {task.description || 'No description available.'}
          </p>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="font-semibold">Status</dt>
              <dd>
                <TaskStatus status={task.status} />
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Priority</dt>
              <dd>{TASK_PRIORITY_LABELS[task.priority] ?? 'Unavailable'}</dd>
            </div>
            <div>
              <dt className="font-semibold">Created</dt>
              <dd>{formatDate(task.createdAt)}</dd>
            </div>
            <div>
              <dt className="font-semibold">Last updated</dt>
              <dd>{formatDate(task.updatedAt)}</dd>
            </div>
            {task.dueDate && (
              <div>
                <dt className="font-semibold">Due date</dt>
                <dd>{formatDate(task.dueDate)}</dd>
              </div>
            )}
          </dl>
        </>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {error && (
          <button
            className="action secondary"
            type="button"
            onClick={() => {
              setError('')
              setAttempt((current) => current + 1)
            }}
          >
            Retry details
          </button>
        )}
        <button className="action secondary" type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  )
}
