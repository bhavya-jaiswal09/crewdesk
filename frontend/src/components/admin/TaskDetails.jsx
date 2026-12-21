import { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import Modal from '../common/Modal'
import {
  fetchEmployees,
  TASK_PRIORITY_LABELS,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'
import TaskStatus from './TaskStatus'

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime())
    ? dateFormat.format(date)
    : 'Unavailable'
}

export default function TaskDetails({
  task,
  teamName,
  employeeName,
  employeeKnown,
  onEmployeesLoaded,
  onClose,
}) {
  const dispatch = useDispatch()

  useEffect(() => {
    if (!task.assignedTo || !task.teamId || employeeKnown) return
    const controller = new AbortController()

    async function loadEmployeeNames() {
      try {
        const employees = await fetchEmployees(task.teamId, controller.signal)
        if (!controller.signal.aborted) onEmployeesLoaded(employees)
      } catch (error) {
        if (!controller.signal.aborted) recheckSession(error, dispatch)
      }
    }

    loadEmployeeNames()
    return () => controller.abort()
  }, [task.assignedTo, task.teamId, employeeKnown, onEmployeesLoaded, dispatch])

  return (
    <Modal title={task.title} onClose={onClose}>
      <p className="mb-5 wrap-anywhere whitespace-pre-wrap text-sm">
        {task.description}
      </p>
      <dl className="grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="font-semibold">Team</dt>
          <dd className="wrap-anywhere">{teamName}</dd>
        </div>
        <div>
          <dt className="font-semibold">Assigned employee</dt>
          <dd className="wrap-anywhere">{employeeName}</dd>
        </div>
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
      <div className="mt-5 flex justify-end">
        <button className="action secondary" type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  )
}
