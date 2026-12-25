import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import AdministratorForm from '../../components/owner/AdministratorForm'
import AdministratorStatusDialog from '../../components/owner/AdministratorStatusDialog'
import AdministratorTable from '../../components/owner/AdministratorTable'
import {
  createAdministrator,
  fetchOrganizations,
  fetchOwnerAdministratorPage,
} from '../../services/ownerService'
import { recheckSession } from '../../store/sessionSlice'

const SORT_OPTIONS = {
  newest: ['Newest first', 'createdAt', 'desc'],
  oldest: ['Oldest first', 'createdAt', 'asc'],
  updated: ['Recently updated', 'updatedAt', 'desc'],
  nameAsc: ['Name A–Z', 'name', 'asc'],
  nameDesc: ['Name Z–A', 'name', 'desc'],
}
const DEFAULT_FILTERS = {
  search: '', isActive: '', organizationId: '', sort: 'newest', page: 1, limit: 10,
}
const fieldClass = 'min-w-0 rounded border border-(--rule) bg-white px-3 py-2'

export default function AdministratorsPage() {
  const dispatch = useDispatch()
  const [administratorPage, setAdministratorPage] = useState(null)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [organizations, setOrganizations] = useState(null)
  const [organizationError, setOrganizationError] = useState(false)
  const [organizationAttempt, setOrganizationAttempt] = useState(0)
  const [notice, setNotice] = useState('')

  const searchText = searchInput.trim()
  const searchTooLong = searchText.length > 100
  const waitingForSearch = searchText !== filters.search

  useEffect(() => {
    const controller = new AbortController()
    async function loadOrganizations() {
      try {
        const result = await fetchOrganizations(undefined, undefined, controller.signal)
        if (!controller.signal.aborted) setOrganizations(result)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setOrganizationError(true)
        recheckSession(requestError, dispatch)
      }
    }
    loadOrganizations()
    return () => controller.abort()
  }, [organizationAttempt, dispatch])

  useEffect(() => {
    if (searchTooLong || !waitingForSearch) return
    const timer = setTimeout(() => {
      setAdministratorPage(null)
      setError(false)
      setFilters((current) => ({ ...current, search: searchText, page: 1 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [searchText, searchTooLong, waitingForSearch])

  useEffect(() => {
    if (waitingForSearch) return
    const controller = new AbortController()
    const { search, isActive, organizationId, sort, page, limit } = filters
    const [, sortBy, sortOrder] = SORT_OPTIONS[sort]

    async function loadAdministrators() {
      try {
        const result = await fetchOwnerAdministratorPage({
          page, limit, sortBy, sortOrder,
          search: search || undefined,
          organizationId: organizationId || undefined,
          isActive: isActive === '' ? undefined : isActive,
        }, controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.pagination.totalPages)
        if (page > lastPage) {
          setFilters((current) => ({ ...current, page: lastPage }))
          return
        }
        setError(false)
        setAdministratorPage(result)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setError(true)
        recheckSession(requestError, dispatch)
      }
    }

    loadAdministrators()
    return () => controller.abort()
  }, [filters, waitingForSearch, attempt, dispatch])

  function reloadAdministrators() {
    setAdministratorPage(null)
    setError(false)
    setAttempt((current) => current + 1)
  }

  function changeFilters(changes) {
    setAdministratorPage(null)
    setError(false)
    setFilters((current) => ({ ...current, page: 1, ...changes }))
  }

  function finishChange(message) {
    setDialog(null)
    setNotice(message)
    reloadAdministrators()
  }

  async function addAdministrator(fields, organizationId) {
    try {
      await createAdministrator(organizationId, fields)
    } catch (requestError) {
      recheckSession(requestError, dispatch)
      throw requestError
    }
  }

  const { data: administrators, pagination } = administratorPage ?? {}
  const hasFilters = Boolean(filters.search || filters.isActive || filters.organizationId)
  const showPageDetails = !waitingForSearch && !error && Boolean(pagination)
  const totalItems = pagination?.totalItems ?? 0
  const firstRecord = totalItems ? (pagination.page - 1) * pagination.limit + 1 : 0
  const lastRecord = totalItems ? Math.min(pagination.page * pagination.limit, totalItems) : 0

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
            Administrators
          </h1>
          <p className="mt-3 text-(--muted)">
            Manage administrator accounts across organizations.
          </p>
        </div>
        <button
          type="button"
          className="action primary"
          disabled={!organizations?.length}
          onClick={() => {
            setNotice('')
            setDialog({ create: true })
          }}
        >
          <Plus size={16} aria-hidden="true" /> Add administrator
        </button>
      </div>

      {notice && (
        <p role="status" className="mt-4 text-sm font-medium text-emerald-800">
          {notice}
        </p>
      )}

      <section className="mt-5 grid gap-4 rounded border border-(--rule) bg-white p-4" aria-label="Administrator filters">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
            Search administrators
            <input
              className={fieldClass}
              type="search"
              placeholder="Name or email"
              value={searchInput}
              aria-invalid={searchTooLong}
              aria-describedby={searchTooLong ? 'administrator-search-error' : undefined}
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
          <p id="administrator-search-error" className="form-error" role="alert">
            Search must be at most 100 characters after trimming.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm font-semibold">
            Status
            <select className={fieldClass} value={filters.isActive} onChange={(event) => changeFilters({ isActive: event.target.value })}>
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Organization
            <select className={fieldClass} value={filters.organizationId} disabled={!organizations} onChange={(event) => changeFilters({ organizationId: event.target.value })}>
              <option value="">All organizations</option>
              {organizations?.map((organization) => (
                <option key={organization._id} value={organization._id}>
                  {organization.name}{!organization.isActive && ' (inactive)'}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Sort by
            <select className={fieldClass} value={filters.sort} onChange={(event) => changeFilters({ sort: event.target.value })}>
              {Object.entries(SORT_OPTIONS).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {organizationError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="form-error" role="alert">Could not load organizations.</p>
            <button type="button" className="action secondary" onClick={() => {
              setOrganizationError(false)
              setOrganizationAttempt((current) => current + 1)
            }}>Retry organizations</button>
          </div>
        ) : !organizations ? (
          <p className="text-sm text-(--muted)" role="status">Loading organizations…</p>
        ) : organizations.length === 0 ? (
          <p className="text-sm text-(--muted)">Create an organization before adding administrators.</p>
        ) : null}
        <button type="button" className="action secondary" onClick={() => {
          setSearchInput('')
          changeFilters(DEFAULT_FILTERS)
        }}>
          Reset filters
        </button>
      </section>

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Administrator listing"
      >
        {waitingForSearch ? null : error ? (
          <div className="p-5">
            <p role="alert" className="form-error">
              Could not load administrators. Try again.
            </p>
            <button
              type="button"
              className="action secondary mt-3"
              onClick={reloadAdministrators}
            >
              Retry
            </button>
          </div>
        ) : !administrators ? (
          <p role="status" className="p-5 text-sm text-(--muted)">
            Loading administrators…
          </p>
        ) : administrators.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            {hasFilters ? 'No administrators match your filters.' : 'No administrators yet.'}
          </p>
        ) : (
          <AdministratorTable
            administrators={administrators}
            showOrganization
            onChangeStatus={(administrator) => {
              setNotice('')
              setDialog({ administrator })
            }}
          />
        )}
        <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-(--rule) p-4" aria-label="Administrator pagination">
          <label className="flex items-center gap-2 text-sm font-semibold">
            Administrators per page
            <select className={fieldClass} value={filters.limit} onChange={(event) => changeFilters({ limit: Number(event.target.value) })}>
              {[10, 20, 50].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
            </select>
          </label>
          {showPageDetails && (
            <p className="text-sm text-(--muted)" role="status">
              {totalItems === 0
                ? 'Showing 0 of 0 administrators'
                : `Showing ${firstRecord}–${lastRecord} of ${totalItems} administrators · Page ${pagination.page} of ${pagination.totalPages}`}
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

      {dialog?.create && (
        <AdministratorForm
          organizations={organizations ?? []}
          onCreate={addAdministrator}
          onCreated={() => finishChange('Administrator added.')}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.administrator && (
        <AdministratorStatusDialog
          administrator={dialog.administrator}
          onSaved={finishChange}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}
