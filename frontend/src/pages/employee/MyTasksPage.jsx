import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import TaskStatus from '../../components/admin/TaskStatus'
import EmployeeTaskDetails from '../../components/employee/EmployeeTaskDetails'
import EmployeeTaskStatusDialog from '../../components/employee/EmployeeTaskStatusDialog'
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '../../services/adminService'
import { fetchEmployeeTasks } from '../../services/employeeService'
import { recheckSession } from '../../store/sessionSlice'

export default function MyTasksPage() {
  const dispatch = useDispatch()
  const [tasks, setTasks] = useState(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [selectedTask, setSelectedTask] = useState(null)
  const [statusTask, setStatusTask] = useState(null)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadTasks() {
      try {
        const data = await fetchEmployeeTasks(controller.signal)
        if (!controller.signal.aborted) setTasks(data)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setError(true)
        recheckSession(requestError, dispatch)
      }
    }

    loadTasks()
    return () => controller.abort()
  }, [attempt, dispatch])

  function reloadTasks() {
    setError(false)
    setAttempt((current) => current + 1)
  }

  function handleStatusSaved(updated) {
    setTasks(
      (current) =>
        current?.map((task) =>
          task._id === updated._id ? { ...task, status: updated.status } : task,
        ) ?? null,
    )
    setStatusTask(null)
    setNotice('Task status updated.')
    reloadTasks()
  }

  return (
    <>
      <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
        My tasks
      </h1>
      <p className="mt-3 text-(--muted)">
        View your assigned tasks and track your progress.
      </p>

      {notice && (
        <p className="mt-4 text-sm font-medium text-emerald-800" role="status">
          {notice}
        </p>
      )}

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Assigned tasks"
      >
        {error && (
          <div className="p-5">
            <p className="form-error" role="alert">
              {tasks === null
                ? 'Could not load your assigned tasks.'
                : 'Could not refresh the task list. The last known tasks are shown.'}
            </p>
            <button
              className="action secondary mt-3"
              type="button"
              onClick={reloadTasks}
            >
              Retry tasks
            </button>
          </div>
        )}
        {tasks === null ? (
          !error && (
            <p className="p-5 text-sm text-(--muted)" role="status">
              Loading your assigned tasks…
            </p>
          )
        ) : tasks.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            No tasks have been assigned to you yet.
          </p>
        ) : (
          <div
            className="overflow-x-auto"
            role="region"
            aria-label="My tasks table"
            tabIndex={0}
          >
            <table className="w-full min-w-96 text-left text-sm">
              <thead className="border-b border-(--rule) bg-brand-cream/60 text-(--muted)">
                <tr>
                  <th className="w-1/2 px-4 py-3 font-semibold" scope="col">
                    Task title
                  </th>
                  <th className="px-4 py-3 font-semibold" scope="col">
                    Priority
                  </th>
                  <th className="px-4 py-3 font-semibold" scope="col">
                    Status
                  </th>
                  <th className="px-4 py-3 font-semibold" scope="col">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--rule)">
                {tasks.map((task) => (
                  <tr key={task._id}>
                    <th
                      className="max-w-64 wrap-anywhere px-4 py-4 font-semibold"
                      scope="row"
                    >
                      {task.title}
                    </th>
                    <td className="px-4 py-4">
                      {TASK_PRIORITY_LABELS[task.priority] ?? 'Unavailable'}
                    </td>
                    <td className="px-4 py-4">
                      <TaskStatus status={task.status} />
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        <button
                          type="button"
                          className="text-(--accent) underline underline-offset-4"
                          aria-label={`View ${task.title}`}
                          onClick={() => setSelectedTask(task)}
                        >
                          View
                        </button>
                        {Object.hasOwn(TASK_STATUS_LABELS, task.status) && (
                          <button
                            type="button"
                            className="text-(--accent) underline underline-offset-4"
                            aria-label={`Update status for ${task.title}`}
                            onClick={() => {
                              setNotice('')
                              setStatusTask(task)
                            }}
                          >
                            Update status
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {statusTask && (
        <EmployeeTaskStatusDialog
          task={statusTask}
          onSaved={handleStatusSaved}
          onUnavailable={reloadTasks}
          onClose={() => setStatusTask(null)}
        />
      )}
      {selectedTask && (
        <EmployeeTaskDetails
          taskId={selectedTask._id}
          title={selectedTask.title}
          onClose={() => setSelectedTask(null)}
        />
      )}
    </>
  )
}
