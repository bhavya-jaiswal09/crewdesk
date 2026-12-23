import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import OrganizationForm from '../../components/owner/OrganizationForm'
import OrganizationTable from '../../components/owner/OrganizationTable'
import {
  createOrganization,
  fetchOwnerOrganizationPage,
  updateOrganization,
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
  search: '', isActive: '', sort: 'newest', page: 1, limit: 10,
}
const fieldClass = 'min-w-0 rounded border border-(--rule) bg-white px-3 py-2'

export default function OrganizationsPage() {
  const dispatch = useDispatch()
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [organizationPage, setOrganizationPage] = useState(null)
  const [listError, setListError] = useState('')
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const searchText = searchInput.trim()
  const searchTooLong = searchText.length > 100
  const waitingForSearch = searchText !== filters.search

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (searchTooLong || !waitingForSearch) return
    const timer = setTimeout(() => {
      setOrganizationPage(null)
      setListError('')
      setFilters((current) => ({ ...current, search: searchText, page: 1 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [searchText, searchTooLong, waitingForSearch])

  useEffect(() => {
    if (waitingForSearch) return
    const controller = new AbortController()
    const { search, isActive, sort, page, limit } = filters
    const [, sortBy, sortOrder] = SORT_OPTIONS[sort]

    async function loadOrganizations() {
      try {
        const result = await fetchOwnerOrganizationPage({
          page, limit, search, isActive, sortBy, sortOrder,
        }, controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.pagination.totalPages)
        if (page > lastPage) {
          setFilters((current) => ({ ...current, page: lastPage }))
          return
        }
        setListError('')
        setOrganizationPage(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setListError('Could not load organizations. Try again.')
        recheckSession(error, dispatch)
      }
    }

    loadOrganizations()
    return () => controller.abort()
  }, [filters, waitingForSearch, attempt, dispatch])

  function changeFilters(changes) {
    setListError('')
    setOrganizationPage(null)
    setFilters((current) => ({ ...current, page: 1, ...changes }))
  }

  function refreshList() {
    setListError('')
    setOrganizationPage(null)
    setAttempt((current) => current + 1)
  }

  async function handleSave(fields) {
    const organization = dialog.organization
    try {
      if (organization) await updateOrganization(organization._id, fields)
      else await createOrganization(fields)
    } catch (error) {
      recheckSession(error, dispatch)
      throw error
    }

    setDialog(null)
    setNotice(organization ? 'Organization updated.' : 'Organization created.')
    refreshList()
  }

  const { data: organizations, pagination } = organizationPage ?? {}
  const hasFilters = Boolean(filters.search || filters.isActive)
  const showPageDetails = !waitingForSearch && !listError && Boolean(pagination)
  const totalItems = pagination?.totalItems ?? 0
  const firstRecord = totalItems ? (pagination.page - 1) * pagination.limit + 1 : 0
  const lastRecord = totalItems ? Math.min(pagination.page * pagination.limit, totalItems) : 0

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
            Organizations
          </h1>
          <p className="mt-3 text-(--muted)">
            Manage the organizations on CrewDesk.
          </p>
        </div>
        <button
          className="action primary"
          type="button"
          onClick={() => {
            setNotice('')
            setDialog({ type: 'form' })
          }}
        >
          <Plus size={16} aria-hidden="true" />
          Create organization
        </button>
      </div>

      {notice && (
        <p role="status" className="mt-4 text-sm font-medium text-emerald-800">
          {notice}
        </p>
      )}

      <section className="mt-5 grid gap-4 rounded border border-(--rule) bg-white p-4" aria-label="Organization filters">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
            Search organizations
            <input
              className={fieldClass}
              type="search"
              placeholder="Organization name"
              value={searchInput}
              aria-invalid={searchTooLong}
              aria-describedby={searchTooLong ? 'organization-search-error' : undefined}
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
          <p id="organization-search-error" className="form-error" role="alert">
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
        aria-label="Organization listing"
      >
        {waitingForSearch ? null : listError ? (
          <div className="p-4">
            <p className="form-error" role="alert">
              {listError}
            </p>
            <button
              type="button"
              className="action secondary mt-3"
              onClick={refreshList}
            >
              Retry
            </button>
          </div>
        ) : !organizations ? (
          <p role="status" className="p-5 text-sm text-(--muted)">
            Loading organizations…
          </p>
        ) : organizations.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            {hasFilters ? 'No organizations match your filters.' : 'No organizations yet.'}
          </p>
        ) : (
          <OrganizationTable
            organizations={organizations}
            onEdit={(organization) => {
              setNotice('')
              setDialog({ type: 'form', organization })
            }}
          />
        )}

        <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-(--rule) p-4" aria-label="Organization pagination">
          <label className="flex items-center gap-2 text-sm font-semibold">
            Organizations per page
            <select className={fieldClass} value={filters.limit} onChange={(event) => changeFilters({ limit: Number(event.target.value) })}>
              {[10, 20, 50].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
            </select>
          </label>
          {showPageDetails && (
            <p className="text-sm text-(--muted)" role="status">
              {totalItems === 0
                ? 'Showing 0 of 0 organizations'
                : `Showing ${firstRecord}–${lastRecord} of ${totalItems} organizations · Page ${pagination.page} of ${pagination.totalPages}`}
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

      {dialog?.type === 'form' && (
        <OrganizationForm
          organization={dialog.organization}
          onSave={handleSave}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}
