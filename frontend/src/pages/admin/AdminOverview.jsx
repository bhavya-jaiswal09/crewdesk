import {
  ArrowRight,
  CircleCheck,
  ClipboardList,
  Network,
  UsersRound,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import { Link } from 'react-router-dom'
import StatCard from '../../components/dashboard/StatCard'
import { ADMIN_PATHS } from '../../routes/roleDestinations'
import {
  fetchTaskStatistics,
  fetchTeamStatistics,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'

const LOADING = { data: null, error: false }
const TASK_STATUSES = [
  { value: 'todo', label: 'Pending' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
]

async function loadStatistics(fetchStatistics, setResult, dispatch, signal) {
  try {
    const data = await fetchStatistics(signal)
    if (!signal.aborted) setResult({ data, error: false })
  } catch (error) {
    if (signal.aborted) return
    setResult({ data: null, error: true })
    recheckSession(error, dispatch)
  }
}

export default function AdminOverview() {
  const dispatch = useDispatch()
  const [teams, setTeams] = useState(LOADING)
  const [tasks, setTasks] = useState(LOADING)
  const [teamAttempt, setTeamAttempt] = useState(0)
  const [taskAttempt, setTaskAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    loadStatistics(fetchTeamStatistics, setTeams, dispatch, controller.signal)
    return () => controller.abort()
  }, [dispatch, teamAttempt])

  useEffect(() => {
    const controller = new AbortController()
    loadStatistics(fetchTaskStatistics, setTasks, dispatch, controller.signal)
    return () => controller.abort()
  }, [dispatch, taskAttempt])

  const teamsLoading = !teams.data && !teams.error
  const tasksLoading = !tasks.data && !tasks.error

  function retryTasks() {
    setTasks(LOADING)
    setTaskAttempt((attempt) => attempt + 1)
  }

  return (
    <>
      <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
        Organization overview
      </h1>
      <p className="mt-3 text-(--muted)">
        Manage your teams, employees and assigned work.
      </p>

      <section className="mt-5" aria-labelledby="organization-statistics">
        <h2 id="organization-statistics" className="mb-4 text-lg font-semibold">
          Organization statistics
        </h2>
        {teamsLoading && (
          <p className="sr-only" role="status">
            Loading team statistics…
          </p>
        )}
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total teams"
            value={teams.data?.total}
            icon={Network}
            loading={teamsLoading}
          />
          <StatCard
            label="Active teams"
            value={teams.data?.active}
            icon={UsersRound}
            loading={teamsLoading}
          />
          <StatCard
            label="Total tasks"
            value={tasks.data?.total}
            icon={ClipboardList}
            loading={tasksLoading}
          />
          <StatCard
            label="Completed tasks"
            value={tasks.data?.counts.completed}
            icon={CircleCheck}
            loading={tasksLoading}
          />
        </dl>
        {teams.error && (
          <div className="mt-4 rounded border border-(--rule) bg-white p-4">
            <p className="form-error" role="alert">
              Could not load team statistics.
            </p>
            <button
              className="action secondary mt-3"
              type="button"
              onClick={() => {
                setTeams(LOADING)
                setTeamAttempt((attempt) => attempt + 1)
              }}
            >
              Retry team statistics
            </button>
          </div>
        )}
      </section>

      <section
        className="mt-6 rounded border border-(--rule) bg-white p-5"
        aria-labelledby="task-summary"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="task-summary" className="text-lg font-semibold">
            Task status summary
          </h2>
          <Link
            className="inline-flex items-center gap-1 text-sm font-medium text-(--accent) underline-offset-4 hover:underline"
            to={ADMIN_PATHS.tasks}
          >
            View all tasks <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        {tasksLoading && (
          <p className="mt-4 text-sm text-(--muted)" role="status">
            Loading task statistics…
          </p>
        )}
        {tasks.error && (
          <div className="mt-4">
            <p className="form-error" role="alert">
              Could not load task statistics.
            </p>
            <button
              className="action secondary mt-3"
              type="button"
              onClick={retryTasks}
            >
              Retry task statistics
            </button>
          </div>
        )}
        {tasks.data && (
          <>
            {tasks.data.total === 0 && (
              <p className="mt-4 text-sm text-(--muted)">No tasks yet.</p>
            )}
            <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-(--rule) pt-4">
              {TASK_STATUSES.map(({ value, label }) => (
                <div key={value}>
                  <dt className="text-sm text-(--muted)">{label}</dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums">
                    {tasks.data.counts[value].toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </section>
    </>
  )
}
