import { ArrowLeft, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import AdministratorStatusDialog from '../../components/owner/AdministratorStatusDialog'
import AdministratorForm from '../../components/owner/AdministratorForm'
import AdministratorTable from '../../components/owner/AdministratorTable'
import OrganizationForm from '../../components/owner/OrganizationForm'
import OrganizationStatus from '../../components/owner/OrganizationStatus'
import { OrganizationDate } from '../../components/owner/OrganizationTable'
import { OWNER_ORGANIZATIONS_PATH } from '../../routes/roleDestinations'
import {
  createAdministrator,
  fetchOrganization,
  fetchOwnerAdministratorPage,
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
const DEFAULT_FILTERS = { search: '', isActive: '', sort: 'newest', page: 1, limit: 10 }
const fieldClass = 'min-w-0 rounded border border-(--rule) bg-white px-3 py-2'

export default function OrganizationDetailsPage() {
  const { organizationId } = useParams()
  return <OrganizationDetails key={organizationId} id={organizationId} />
}

function OrganizationDetails({ id }) {
  const dispatch = useDispatch()
  const setBreadcrumb = useOutletContext()
  const validId = /^[a-f0-9]{24}$/i.test(id)
  const [organization, setOrganization] = useState(null)
  const [organizationError, setOrganizationError] = useState('')
  const [organizationAttempt, setOrganizationAttempt] = useState(0)
  const [administratorPage, setAdministratorPage] = useState(null)
  const [administratorCount, setAdministratorCount] = useState(null)
  const [countAttempt, setCountAttempt] = useState(0)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [administratorError, setAdministratorError] = useState('')
  const [administratorAttempt, setAdministratorAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const canLoadAdministrators = validId && Boolean(organization)
  const searchText = searchInput.trim()
  const searchTooLong = searchText.length > 100
  const waitingForSearch = searchText !== filters.search

  useEffect(() => {
    if (!validId) return
    const controller = new AbortController()

    async function loadOrganization() {
      try {
        const data = await fetchOrganization(id, controller.signal)
        if (controller.signal.aborted) return
        setOrganization(data)
        setBreadcrumb({ id, name: data.name })
      } catch (error) {
        if (controller.signal.aborted) return
        setOrganizationError(
          error.response?.status === 404
            ? 'Organization not found.'
            : 'Could not load the organization. Try again.',
        )
        recheckSession(error, dispatch)
      }
    }

    loadOrganization()
    return () => controller.abort()
  }, [dispatch, id, organizationAttempt, setBreadcrumb, validId])

  useEffect(() => {
    if (!canLoadAdministrators) return
    const controller = new AbortController()
    async function loadAdministratorCount() {
      try {
        const result = await fetchOwnerAdministratorPage({
          organizationId: id, page: 1, limit: 1,
        }, controller.signal)
        if (!controller.signal.aborted) setAdministratorCount(result.pagination.totalItems)
      } catch (error) {
        if (controller.signal.aborted) return
        setAdministratorCount('Unavailable')
        recheckSession(error, dispatch)
      }
    }
    loadAdministratorCount()
    return () => controller.abort()
  }, [canLoadAdministrators, countAttempt, dispatch, id])

  useEffect(() => {
    if (searchTooLong || !waitingForSearch) return
    const timer = setTimeout(() => {
      setAdministratorPage(null)
      setAdministratorError('')
      setFilters((current) => ({ ...current, search: searchText, page: 1 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [searchText, searchTooLong, waitingForSearch])

  useEffect(() => {
    if (!canLoadAdministrators || waitingForSearch) return
    const controller = new AbortController()
    const { page, limit, search, isActive, sort } = filters
    const [, sortBy, sortOrder] = SORT_OPTIONS[sort]

    async function loadAdministrators() {
      try {
        const result = await fetchOwnerAdministratorPage({
          organizationId: id, page, limit, sortBy, sortOrder,
          search: search || undefined,
          isActive: isActive || undefined,
        }, controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.pagination.totalPages)
        if (page > lastPage) {
          setFilters((current) => ({ ...current, page: lastPage }))
          return
        }
        setAdministratorError('')
        setAdministratorPage(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setAdministratorError('Could not load the administrators. Try again.')
        recheckSession(error, dispatch)
      }
    }

    loadAdministrators()
    return () => controller.abort()
  }, [administratorAttempt, canLoadAdministrators, dispatch, filters, id, waitingForSearch])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  function finishAdministratorChange(message) {
    setDialog(null)
    setNotice(message)
    retryAdministrators()
  }

  function retryAdministrators() {
    setAdministratorError('')
    setAdministratorPage(null)
    setAdministratorAttempt((attempt) => attempt + 1)
  }

  function changeFilters(changes) {
    setAdministratorError('')
    setAdministratorPage(null)
    setFilters((current) => ({ ...current, page: 1, ...changes }))
  }

  function retryOrganization() {
    setOrganizationError('')
    setOrganizationAttempt((attempt) => attempt + 1)
  }

  async function saveOrganization(fields) {
    try {
      await updateOrganization(id, fields)
    } catch (error) {
      recheckSession(error, dispatch)
      throw error
    }

    setDialog(null)
    setNotice('Organization updated.')
    retryOrganization()
  }

  async function addAdministrator(fields) {
    try {
      await createAdministrator(id, fields)
    } catch (error) {
      recheckSession(error, dispatch)
      throw error
    }
  }

  const { data: administrators, pagination } = administratorPage ?? {}
  const hasFilters = Boolean(filters.search || filters.isActive)
  const showPageDetails = !waitingForSearch && !administratorError && Boolean(pagination)
  const totalItems = pagination?.totalItems ?? 0
  const firstRecord = totalItems ? (pagination.page - 1) * pagination.limit + 1 : 0
  const lastRecord = totalItems ? Math.min(pagination.page * pagination.limit, totalItems) : 0

  return (
    <>
      <Link
        className="inline-flex items-center gap-2 text-sm font-medium text-(--accent) underline-offset-4 hover:underline"
        to={OWNER_ORGANIZATIONS_PATH}
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to organizations
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <h1 className="min-w-0 wrap-anywhere text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
          {organization?.name ?? 'Organization details'}
        </h1>
        {organization && (
          <button
            className="action secondary"
            type="button"
            onClick={() => {
              setNotice('')
              setDialog({ type: 'edit' })
            }}
          >
            Edit organization
          </button>
        )}
      </div>

      {!validId && (
        <p role="alert" className="form-error mt-4">
          This organization ID is invalid.
        </p>
      )}
      {validId && !organization && !organizationError && (
        <p role="status" className="mt-4 text-sm text-(--muted)">
          Loading organization…
        </p>
      )}
      {organizationError && (
        <div className="mt-4 rounded border border-(--rule) bg-white p-4">
          <p role="alert" className="form-error">
            {organizationError}
          </p>
          <button
            className="action secondary mt-3"
            type="button"
            onClick={retryOrganization}
          >
            Retry organization
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm font-medium text-emerald-800">
          {notice}
        </p>
      )}

      {organization && (
        <>
          <section
            className="mt-5 rounded border border-(--rule) bg-white p-5"
            aria-labelledby="organization-information"
          >
            <h2
              id="organization-information"
              className="mb-4 text-lg font-semibold"
            >
              Organization information
            </h2>
            <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
              <div>
                <dt className="text-(--muted)">Name</dt>
                <dd className="mt-1 wrap-anywhere font-semibold">
                  {organization.name}
                </dd>
              </div>
              <div>
                <dt className="text-(--muted)">Status</dt>
                <dd className="mt-1">
                  <OrganizationStatus active={organization.isActive} />
                </dd>
              </div>
              <div>
                <dt className="text-(--muted)">Created</dt>
                <dd className="mt-1">
                  <OrganizationDate value={organization.createdAt} />
                </dd>
              </div>
              <div>
                <dt className="text-(--muted)">Administrators</dt>
                <dd className="mt-1 tabular-nums">
                  {administratorCount?.toLocaleString() ?? 'Loading…'}
                  {administratorCount === 'Unavailable' && (
                    <button type="button" className="ml-2 text-(--accent) underline" onClick={() => {
                      setAdministratorCount(null)
                      setCountAttempt((current) => current + 1)
                    }}>Retry count</button>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <section
            className="mt-6 rounded border border-(--rule) bg-white"
            aria-labelledby="organization-administrators"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
              <h2
                id="organization-administrators"
                className="text-lg font-semibold"
              >
                Administrators
              </h2>
              <button
                type="button"
                className="action primary"
                onClick={() => {
                  setNotice('')
                  setDialog({ type: 'add' })
                }}
              >
                <Plus size={16} aria-hidden="true" /> Add administrator
              </button>
            </div>
            <div className="grid gap-4 border-t border-(--rule) p-4" role="group" aria-label="Administrator filters">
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
            </div>
            {waitingForSearch ? null : administratorError ? (
              <div className="border-t border-(--rule) p-4">
                <p role="alert" className="form-error">{administratorError}</p>
                <button type="button" className="action secondary mt-3" onClick={retryAdministrators}>
                  Retry administrators
                </button>
              </div>
            ) : !administrators ? (
              <p role="status" className="border-t border-(--rule) p-4 text-sm text-(--muted)">
                Loading administrators…
              </p>
            ) : administrators.length === 0 ? (
              <p className="border-t border-(--rule) p-4 text-sm text-(--muted)">
                {hasFilters ? 'No administrators match your filters.' : 'This organization has no administrators yet.'}
              </p>
            ) : (
              <AdministratorTable
                administrators={administrators}
                onChangeStatus={(administrator) => {
                  setNotice('')
                  setDialog({ type: 'status', administrator })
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
        </>
      )}

      {dialog?.type === 'edit' && (
        <OrganizationForm
          organization={organization}
          onClose={() => setDialog(null)}
          onSave={saveOrganization}
        />
      )}
      {dialog?.type === 'add' && (
        <AdministratorForm
          organization={organization}
          onClose={() => setDialog(null)}
          onCreate={addAdministrator}
          onCreated={() => {
            setCountAttempt((current) => current + 1)
            finishAdministratorChange('Administrator added.')
          }}
        />
      )}
      {dialog?.type === 'status' && (
        <AdministratorStatusDialog
          administrator={dialog.administrator}
          onClose={() => setDialog(null)}
          onSaved={finishAdministratorChange}
        />
      )}
    </>
  )
}
