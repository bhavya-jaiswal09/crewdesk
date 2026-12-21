import {
  ArrowRight,
  CircleCheck,
  CircleDot,
  ClipboardList,
  Clock,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import { Link } from 'react-router-dom'
import TaskStatus from '../../components/admin/TaskStatus'
import StatCard from '../../components/dashboard/StatCard'
import { EMPLOYEE_PATHS } from '../../routes/roleDestinations'
import { TASK_PRIORITY_LABELS } from '../../services/adminService'
import { fetchEmployeeTasks } from '../../services/employeeService'
import { recheckSession } from '../../store/sessionSlice'

export default function EmployeeOverview() {
  const dispatch = useDispatch()
  const [tasks, setTasks] = useState(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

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

  const loading = tasks === null && !error
  const pending = tasks?.filter((task) => task.status === 'todo').length
  const inProgress = tasks?.filter(
    (task) => task.status === 'in-progress',
  ).length
  const completed = tasks?.filter((task) => task.status === 'completed').length

  let preview = tasks?.slice(0, 5) ?? []
  if (tasks?.every((task) => Number.isFinite(Date.parse(task.createdAt)))) {
    preview = tasks
      .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 5)
  }

  return (
    <>
      <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
        My workspace
      </h1>
      <p className="mt-3 text-(--muted)">
        View your assigned work and keep your progress up to date.
      </p>

      <section className="mt-5" aria-labelledby="employee-task-overview">
        <h2 id="employee-task-overview" className="mb-4 text-lg font-semibold">
          Task overview
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total tasks"
            value={tasks?.length}
            icon={ClipboardList}
            loading={loading}
          />
          <StatCard
            label="Pending"
            value={pending}
            icon={Clock}
            loading={loading}
          />
          <StatCard
            label="In progress"
            value={inProgress}
            icon={CircleDot}
            loading={loading}
          />
          <StatCard
            label="Completed"
            value={completed}
            icon={CircleCheck}
            loading={loading}
          />
        </dl>
      </section>

      <section
        className="mt-6 rounded border border-(--rule) bg-white"
        aria-labelledby="employee-assigned-tasks"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <h2 id="employee-assigned-tasks" className="text-lg font-semibold">
            My assigned tasks
          </h2>
          <Link
            className="inline-flex items-center gap-1 text-sm font-medium text-(--accent) underline-offset-4 hover:underline"
            to={EMPLOYEE_PATHS.tasks}
          >
            View all tasks <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        {loading && (
          <p
            className="border-t border-(--rule) p-5 text-sm text-(--muted)"
            role="status"
          >
            Loading your assigned tasks…
          </p>
        )}
        {error && (
          <div className="border-t border-(--rule) p-5">
            <p className="form-error" role="alert">
              Could not load your assigned tasks.
            </p>
            <button
              type="button"
              className="action secondary mt-3"
              onClick={() => {
                setError(false)
                setAttempt((current) => current + 1)
              }}
            >
              Retry tasks
            </button>
          </div>
        )}
        {tasks?.length === 0 && (
          <p className="border-t border-(--rule) p-5 text-sm text-(--muted)">
            No tasks have been assigned to you yet.
          </p>
        )}
        {preview.length > 0 && (
          <table
            className="w-full table-fixed text-left text-xs sm:text-sm"
            aria-labelledby="employee-assigned-tasks"
          >
            <thead className="border-y border-(--rule) bg-brand-cream/60 text-(--muted)">
              <tr>
                <th
                  scope="col"
                  className="w-1/2 px-3 py-3 font-semibold sm:px-5"
                >
                  Task title
                </th>
                <th
                  scope="col"
                  className="w-1/5 px-2 py-3 font-semibold sm:px-5"
                >
                  Priority
                </th>
                <th scope="col" className="px-2 py-3 font-semibold sm:px-5">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--rule)">
              {preview.map((task) => (
                <tr key={task._id}>
                  <th
                    scope="row"
                    className="wrap-anywhere px-3 py-4 font-semibold sm:px-5"
                  >
                    {task.title}
                  </th>
                  <td className="wrap-anywhere px-2 py-4 sm:px-5">
                    {TASK_PRIORITY_LABELS[task.priority] ?? 'Unavailable'}
                  </td>
                  <td className="px-2 py-4 sm:px-5">
                    <TaskStatus status={task.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
