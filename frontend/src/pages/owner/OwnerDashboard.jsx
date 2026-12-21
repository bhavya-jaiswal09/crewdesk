import { Building2, CircleCheck, CircleMinus, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import StatCard from '../../components/dashboard/StatCard'
import RecentOrganizations from '../../components/owner/RecentOrganizations'
import {
  fetchOwnerStatistics,
  fetchRecentOrganizations,
} from '../../services/ownerService'
import { restoreSession } from '../../store/sessionSlice'

const INITIAL_RESULT = { data: null, error: false }
const SESSION_ERROR_STATUSES = [400, 401, 403, 404]

async function loadAnalytics(request, setResult, dispatch, signal) {
  try {
    const data = await request(signal)
    if (!signal.aborted) setResult({ data, error: false })
  } catch (error) {
    if (signal.aborted) return
    setResult({ data: null, error: true })

    if (SESSION_ERROR_STATUSES.includes(error.response?.status)) {
      dispatch(restoreSession({ recheck: true }))
    }
  }
}

export default function OwnerDashboard() {
  const dispatch = useDispatch()
  const [statistics, setStatistics] = useState(INITIAL_RESULT)
  const [recent, setRecent] = useState(INITIAL_RESULT)
  const [statisticsAttempt, setStatisticsAttempt] = useState(0)
  const [recentAttempt, setRecentAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    loadAnalytics(
      fetchOwnerStatistics,
      setStatistics,
      dispatch,
      controller.signal,
    )
    return () => controller.abort()
  }, [dispatch, statisticsAttempt])

  useEffect(() => {
    const controller = new AbortController()
    loadAnalytics(
      fetchRecentOrganizations,
      setRecent,
      dispatch,
      controller.signal,
    )
    return () => controller.abort()
  }, [dispatch, recentAttempt])

  const counts = statistics.data
  const statisticsLoading = counts === null && !statistics.error
  const inactiveOrganizations = counts
    ? counts.totalOrganizations - counts.activeOrganizations
    : null

  return (
    <>
      <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
        Platform overview
      </h1>
      <p className="mt-3 max-w-xl text-(--muted)">
        Review organizations and platform activity across CrewDesk.
      </p>

      <section className="mt-5" aria-labelledby="overview-statistics">
        <h2 id="overview-statistics" className="mb-4 text-lg font-semibold">
          Overview statistics
        </h2>
        {statisticsLoading && (
          <p className="sr-only" role="status">
            Loading overview statistics…
          </p>
        )}
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total organizations"
            value={counts?.totalOrganizations}
            icon={Building2}
            loading={statisticsLoading}
          />
          <StatCard
            label="Active organizations"
            value={counts?.activeOrganizations}
            icon={CircleCheck}
            loading={statisticsLoading}
          />
          <StatCard
            label="Inactive organizations"
            value={inactiveOrganizations}
            icon={CircleMinus}
            loading={statisticsLoading}
          />
          <StatCard
            label="Total administrators"
            value={counts?.totalAdmins}
            icon={UsersRound}
            loading={statisticsLoading}
          />
        </dl>
        {statistics.error && (
          <div className="mt-4 rounded border border-(--rule) bg-white p-4">
            <p className="form-error" role="alert">
              Could not load overview statistics.
            </p>
            <button
              className="action secondary mt-3"
              type="button"
              onClick={() => {
                setStatistics(INITIAL_RESULT)
                setStatisticsAttempt((attempt) => attempt + 1)
              }}
            >
              Retry statistics
            </button>
          </div>
        )}
      </section>

      <RecentOrganizations
        organizations={recent.data}
        error={recent.error}
        onRetry={() => {
          setRecent(INITIAL_RESULT)
          setRecentAttempt((attempt) => attempt + 1)
        }}
      />
    </>
  )
}
