import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import TeamDialog from '../../components/admin/TeamDialog'
import {
  createTeam,
  deactivateTeam,
  fetchAdminTeamPage,
  updateTeam,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const SUCCESS_MESSAGES = {
  create: 'Team created.',
  rename: 'Team renamed.',
  deactivate: 'Team deactivated.',
  reactivate: 'Team reactivated.',
}
const SORT_OPTIONS = {
  newest: ['Newest first', 'createdAt', 'desc'],
  oldest: ['Oldest first', 'createdAt', 'asc'],
  updated: ['Recently updated', 'updatedAt', 'desc'],
  nameAsc: ['Name A–Z', 'name', 'asc'],
  nameDesc: ['Name Z–A', 'name', 'desc'],
}
const DEFAULT_FILTERS = {
  search: '', isActive: '', sort: 'newest', page: 1, limit: 10,
}
const fieldClass = 'min-w-0 rounded border border-(--rule) bg-white px-3 py-2'

function formatDate(value) {
  if (!value) return 'Unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : dateFormat.format(date)
}

export default function TeamsPage() {
  const dispatch = useDispatch()
  const [teamPage, setTeamPage] = useState(null)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')

  const searchText = searchInput.trim()
  const searchTooLong = searchText.length > 100
  const waitingForSearch = searchText !== filters.search

  useEffect(() => {
    if (searchTooLong || !waitingForSearch) return
    const timer = setTimeout(() => {
      setTeamPage(null)
      setError(false)
      setFilters((current) => ({ ...current, search: searchText, page: 1 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [searchText, searchTooLong, waitingForSearch])

  useEffect(() => {
    if (waitingForSearch) return
    const controller = new AbortController()
    const { search, isActive, sort, page, limit } = filters
    const [, sortBy, sortOrder] = SORT_OPTIONS[sort]

    async function loadTeams() {
      try {
        const result = await fetchAdminTeamPage({
          page, limit, sortBy, sortOrder,
          search: search || undefined,
          isActive: isActive === '' ? undefined : isActive,
        }, controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.pagination.totalPages)
        if (page > lastPage) {
          setFilters((current) => ({ ...current, page: lastPage }))
          return
        }
        setError(false)
        setTeamPage(result)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setError(true)
        recheckSession(requestError, dispatch)
      }
    }

    loadTeams()
    return () => controller.abort()
  }, [filters, waitingForSearch, attempt, dispatch])

  function reloadTeams() {
    setTeamPage(null)
    setError(false)
    setAttempt((current) => current + 1)
  }

  function changeFilters(changes) {
    setTeamPage(null)
    setError(false)
    setFilters((current) => ({ ...current, page: 1, ...changes }))
  }

  function openDialog(action, team) {
    setNotice('')
    setDialog({ action, team })
  }

  async function saveTeam(name) {
    const { action, team } = dialog
    try {
      if (action === 'create') await createTeam(name)
      else if (action === 'deactivate') await deactivateTeam(team._id)
      else if (action === 'reactivate') await updateTeam(team._id, { isActive: true })
      else await updateTeam(team._id, { name })
    } catch (requestError) {
      recheckSession(requestError, dispatch)
      throw requestError
    }

    setDialog(null)
    setNotice(SUCCESS_MESSAGES[action])
    reloadTeams()
  }

  const { data: teams, pagination } = teamPage ?? {}
  const hasFilters = Boolean(filters.search || filters.isActive)
  const showPageDetails = !waitingForSearch && !error && Boolean(pagination)
  const totalItems = pagination?.totalItems ?? 0
  const firstRecord = totalItems ? (pagination.page - 1) * pagination.limit + 1 : 0
  const lastRecord = totalItems ? Math.min(pagination.page * pagination.limit, totalItems) : 0

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
            Teams
          </h1>
          <p className="mt-3 text-(--muted)">
            Create and manage teams within your organization.
          </p>
        </div>
        <button
          type="button"
          className="action primary"
          onClick={() => openDialog('create')}
        >
          <Plus size={16} aria-hidden="true" /> Create team
        </button>
      </div>

      {notice && (
        <p role="status" className="mt-4 text-sm font-medium text-emerald-800">
          {notice}
        </p>
      )}

      <section className="mt-5 grid gap-4 rounded border border-(--rule) bg-white p-4" aria-label="Team filters">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
            Search teams
            <input
              className={fieldClass}
              type="search"
              placeholder="Team name"
              value={searchInput}
              aria-invalid={searchTooLong}
              aria-describedby={searchTooLong ? 'team-search-error' : undefined}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </label>
          <button type="button" className="action secondary" disabled={!searchInput} onClick={() => {
            setSearchInput('')
            changeFilters({ search: '' })
          }}>
            Clear search
          </button>
        </div>
        {searchTooLong && (
          <p id="team-search-error" className="form-error" role="alert">
            Search must be at most 100 characters after trimming.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold">
            Status
            <select className={fieldClass} value={filters.isActive} onChange={(event) => changeFilters({ isActive: event.target.value })}>
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Sort by
            <select className={fieldClass} value={filters.sort} onChange={(event) => changeFilters({ sort: event.target.value })}>
              {Object.entries(SORT_OPTIONS).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <button type="button" className="action secondary" onClick={() => {
          setSearchInput('')
          changeFilters(DEFAULT_FILTERS)
        }}>
          Reset filters
        </button>
      </section>

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Team listing"
      >
        {waitingForSearch ? null : error ? (
          <div className="p-5">
            <p role="alert" className="form-error">
              Could not load teams. Try again.
            </p>
            <button
              type="button"
              className="action secondary mt-3"
              onClick={reloadTeams}
            >
              Retry
            </button>
          </div>
        ) : !teams ? (
          <p role="status" className="p-5 text-sm text-(--muted)">
            Loading teams…
          </p>
        ) : teams.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            {hasFilters ? 'No teams match your filters.' : 'No teams yet. Create a team to get started.'}
          </p>
        ) : (
          <div
            className="overflow-x-auto"
            role="region"
            aria-label="Teams table"
            tabIndex={0}
          >
            <table className="w-full min-w-112 text-left text-sm">
              <thead className="border-b border-(--rule) bg-brand-cream/60 text-(--muted)">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Team name
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Created
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--rule)">
                {teams.map((team) => (
                  <tr key={team._id}>
                    <th
                      scope="row"
                      className="max-w-64 wrap-anywhere px-4 py-4 font-semibold"
                    >
                      {team.name}
                    </th>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className={`size-2 shrink-0 rounded-full ${team.isActive ? 'bg-emerald-600' : 'bg-stone-400'}`}
                          aria-hidden="true"
                        />
                        {team.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-4">{formatDate(team.createdAt)}</td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {team.isActive && (
                          <button
                            type="button"
                            className="text-(--accent) underline underline-offset-4"
                            aria-label={`Rename ${team.name}`}
                            onClick={() => openDialog('rename', team)}
                          >
                            Rename
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-(--accent) underline underline-offset-4"
                          aria-label={`${team.isActive ? 'Deactivate' : 'Reactivate'} ${team.name}`}
                          onClick={() =>
                            openDialog(
                              team.isActive ? 'deactivate' : 'reactivate',
                              team,
                            )
                          }
                        >
                          {team.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-(--rule) p-4" aria-label="Team pagination">
          <label className="flex items-center gap-2 text-sm font-semibold">
            Teams per page
            <select className={fieldClass} value={filters.limit} onChange={(event) => changeFilters({ limit: Number(event.target.value) })}>
              {[10, 20, 50].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
            </select>
          </label>
          {showPageDetails && (
            <p className="text-sm text-(--muted)" role="status">
              {totalItems === 0
                ? 'Showing 0 of 0 teams'
                : `Showing ${firstRecord}–${lastRecord} of ${totalItems} teams · Page ${pagination.page} of ${pagination.totalPages}`}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" className="action secondary"
              disabled={!showPageDetails || !totalItems || !pagination.hasPreviousPage}
              onClick={() => changeFilters({ page: pagination.page - 1 })}>Previous</button>
            <button type="button" className="action secondary"
              disabled={!showPageDetails || !totalItems || !pagination.hasNextPage}
              onClick={() => changeFilters({ page: pagination.page + 1 })}>Next</button>
          </div>
        </nav>
      </section>

      {dialog && (
        <TeamDialog
          action={dialog.action}
          team={dialog.team}
          onSave={saveTeam}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}
