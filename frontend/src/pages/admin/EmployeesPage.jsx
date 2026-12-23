import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import EmployeeForm from '../../components/admin/EmployeeForm'
import EmployeeTable from '../../components/admin/EmployeeTable'
import {
  createEmployee,
  deactivateEmployee,
  fetchEmployeePage,
  fetchTeams,
  reactivateEmployee,
  transferEmployee,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'

const SORT_OPTIONS = {
  newest: ['Newest first', 'createdAt', 'desc'],
  oldest: ['Oldest first', 'createdAt', 'asc'],
  updated: ['Recently updated', 'updatedAt', 'desc'],
  nameAsc: ['Name A–Z', 'name', 'asc'],
  nameDesc: ['Name Z–A', 'name', 'desc'],
}
const DEFAULT_FILTERS = {
  search: '', teamId: '', isActive: '', sort: 'newest', page: 1, limit: 10,
}
const fieldClass = 'min-w-0 rounded border border-(--rule) bg-white px-3 py-2'

export default function EmployeesPage() {
  const dispatch = useDispatch()
  const [teams, setTeams] = useState(null)
  const [teamError, setTeamError] = useState(false)
  const [teamAttempt, setTeamAttempt] = useState(0)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [employeeResult, setEmployeeResult] = useState(null)
  const [employeeAttempt, setEmployeeAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')

  const selectedTeam = teams?.find((team) => team._id === filters.teamId)
  const activeTeams = teams?.filter((team) => team.isActive) ?? []
  const destinationTeams = activeTeams.filter((team) => team._id !== dialog?.employee?.teamId)
  const searchText = searchInput.trim()
  const searchTooLong = searchText.length > 100
  const waitingForSearch = searchText !== filters.search

  useEffect(() => {
    if (searchTooLong || !waitingForSearch) return
    const timer = setTimeout(() => {
      setEmployeeResult(null)
      setFilters((current) => ({ ...current, search: searchText, page: 1 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [searchText, searchTooLong, waitingForSearch])

  useEffect(() => {
    const controller = new AbortController()

    async function loadTeams() {
      try {
        const result = await fetchTeams(controller.signal)
        if (!controller.signal.aborted) setTeams(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setTeamError(true)
        recheckSession(error, dispatch)
      }
    }

    loadTeams()
    return () => controller.abort()
  }, [teamAttempt, dispatch])

  useEffect(() => {
    if (waitingForSearch) return
    const controller = new AbortController()
    const { search, teamId, isActive, sort, page, limit } = filters
    const [, sortBy, sortOrder] = SORT_OPTIONS[sort]

    async function loadEmployees() {
      try {
        const result = await fetchEmployeePage({
          page, limit, sortBy, sortOrder,
          search: search || undefined,
          teamId: teamId || undefined,
          isActive: isActive || undefined,
        }, controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.pagination.totalPages)
        if (page > lastPage) {
          setFilters((current) => ({ ...current, page: lastPage }))
          return
        }
        setEmployeeResult(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setEmployeeResult({ error: true })
        recheckSession(error, dispatch)
      }
    }

    loadEmployees()
    return () => controller.abort()
  }, [filters, waitingForSearch, employeeAttempt, dispatch])

  function changeFilters(changes) {
    setEmployeeResult(null)
    setFilters((current) => ({ ...current, page: 1, ...changes }))
  }

  function reloadEmployees() {
    setEmployeeResult(null)
    setEmployeeAttempt((attempt) => attempt + 1)
  }

  function openDialog(action, employee) {
    setNotice('')
    setDialog({ action, employee })
  }

  async function saveEmployee(values) {
    const { action, employee } = dialog
    let success
    try {
      if (action === 'create') {
        const { teamId: destinationId, name, email, password } = values
        await createEmployee(destinationId, { name, email, password })
        success = 'Employee added.'
      } else if (action === 'transfer') {
        await transferEmployee(employee._id, values.teamId)
        const destination = destinationTeams.find(
          (team) => team._id === values.teamId,
        )
        success = destination ? `Employee transferred to ${destination.name}.` : 'Employee transferred.'
      } else if (action === 'deactivate') {
        await deactivateEmployee(employee._id)
        success = 'Employee deactivated.'
      } else {
        await reactivateEmployee(employee._id)
        success = 'Employee reactivated.'
      }
    } catch (error) {
      recheckSession(error, dispatch)
      throw error
    }

    setNotice(success)
    setDialog(null)
    reloadEmployees()
  }

  const { data: employees, pagination, error: employeeError } = employeeResult ?? {}
  const hasFilters = Boolean(filters.search || filters.teamId || filters.isActive)
  const showPageDetails = !waitingForSearch && Boolean(pagination)
  const totalItems = pagination?.totalItems ?? 0
  const firstRecord = totalItems ? (pagination.page - 1) * pagination.limit + 1 : 0
  const lastRecord = totalItems ? Math.min(pagination.page * pagination.limit, totalItems) : 0

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
            Employees
          </h1>
          <p className="mt-3 text-(--muted)">
            Manage employees and their team assignments.
          </p>
        </div>
        <button
          type="button"
          className="action primary"
          disabled={!activeTeams.length}
          onClick={() => openDialog('create')}
        >
          <Plus size={16} aria-hidden="true" /> Add employee
        </button>
      </div>

      {notice && (
        <p className="mt-4 text-sm font-medium text-emerald-800" role="status">
          {notice}
        </p>
      )}

      <section className="mt-5 grid gap-4 rounded border border-(--rule) bg-white p-4" aria-label="Employee filters">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
            Search employees
            <input
              className={fieldClass}
              type="search"
              placeholder="Name or email"
              value={searchInput}
              aria-invalid={searchTooLong}
              aria-describedby={searchTooLong ? 'employee-search-error' : undefined}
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
          <p id="employee-search-error" className="form-error" role="alert">
            Search must be at most 100 characters after trimming.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm font-semibold">
            Team
            <select className={fieldClass} value={filters.teamId} disabled={!teams} onChange={(event) => changeFilters({ teamId: event.target.value })}>
              <option value="">All teams</option>
              {teams?.map((team) => (
                <option key={team._id} value={team._id}>{team.name}{!team.isActive && ' (inactive)'}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Account status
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
        {teamError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="form-error" role="alert">Could not load teams.</p>
            <button type="button" className="action secondary" onClick={() => {
              setTeamError(false)
              setTeamAttempt((attempt) => attempt + 1)
            }}>
              Retry teams
            </button>
          </div>
        ) : !teams ? (
          <p className="text-sm text-(--muted)" role="status">Loading teams…</p>
        ) : !activeTeams.length ? (
          <p className="text-sm text-(--muted)">An active team is required to add employees.</p>
        ) : null}
        <button type="button" className="action secondary" onClick={() => {
          setSearchInput('')
          changeFilters(DEFAULT_FILTERS)
        }}>
          Reset filters
        </button>
      </section>

      <section className="mt-5 rounded border border-(--rule) bg-white" aria-label="Employee listing">
        {waitingForSearch ? null : employeeError ? (
          <div className="p-5">
            <p className="form-error" role="alert">Could not load employees.</p>
            <button type="button" className="action secondary mt-3" onClick={reloadEmployees}>
              Retry employees
            </button>
          </div>
        ) : !employees ? (
          <p className="p-5 text-sm text-(--muted)" role="status">Loading employees…</p>
        ) : employees.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            {hasFilters ? 'No employees match your filters.' : 'No employees yet.'}
          </p>
        ) : (
          <EmployeeTable employees={employees} activeTeams={activeTeams} onAction={openDialog} />
        )}

        <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-(--rule) p-4" aria-label="Employee pagination">
          <label className="flex items-center gap-2 text-sm font-semibold">
            Employees per page
            <select className={fieldClass} value={filters.limit} onChange={(event) => changeFilters({ limit: Number(event.target.value) })}>
              {[10, 20, 50].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
            </select>
          </label>
          {showPageDetails && (
            <p className="text-sm text-(--muted)" role="status">
              {totalItems === 0
                ? 'Showing 0 of 0 employees'
                : `Showing ${firstRecord}–${lastRecord} of ${totalItems} employees · Page ${pagination.page} of ${pagination.totalPages}`}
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
        <EmployeeForm
          action={dialog.action}
          employee={dialog.employee}
          selectedTeam={selectedTeam}
          teams={dialog.action === 'transfer' ? destinationTeams : activeTeams}
          onSave={saveEmployee}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}
