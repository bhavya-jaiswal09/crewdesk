import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import Modal from '../../components/common/Modal'
import TaskDetails from '../../components/admin/TaskDetails'
import TaskForm from '../../components/admin/TaskForm'
import TaskTable from '../../components/admin/TaskTable'
import {
  createTask,
  deleteTask,
  fetchEmployees,
  fetchOrganizationEmployees,
  fetchTaskPage,
  fetchTeams,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  updateTask,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'

const SORT_OPTIONS = {
  newest: ['Newest first', 'createdAt', 'desc'],
  oldest: ['Oldest first', 'createdAt', 'asc'],
  updated: ['Recently updated', 'updatedAt', 'desc'],
  titleAsc: ['Title A–Z', 'title', 'asc'],
  titleDesc: ['Title Z–A', 'title', 'desc'],
}
const DEFAULT_FILTERS = {
  search: '', status: '', priority: '', teamId: '', assignedTo: '', sort: 'newest', page: 1, limit: 10,
}
const fieldClass = 'min-w-0 rounded border border-(--rule) bg-white px-3 py-2'

function employeeName(task) {
  return task?.assignedTo
    ? (task.assignedEmployeeName ?? 'Name unavailable')
    : 'Unassigned'
}

export default function TasksPage() {
  const dispatch = useDispatch()
  const [taskPage, setTaskPage] = useState(null)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [employees, setEmployees] = useState(null)
  const [employeeError, setEmployeeError] = useState(false)
  const [employeeAttempt, setEmployeeAttempt] = useState(0)
  const [taskError, setTaskError] = useState(false)
  const [taskAttempt, setTaskAttempt] = useState(0)
  const [teams, setTeams] = useState(null)
  const [teamError, setTeamError] = useState(false)
  const [teamAttempt, setTeamAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const [deletePending, setDeletePending] = useState(false)
  const [deleteError, setDeleteError] = useState(false)
  const [deleteNotice, setDeleteNotice] = useState('')
  const deleting = useRef(false)
  const { search, teamId } = filters
  const searchText = searchInput.trim()
  // Wait for new team options before sending an existing employee selection.
  const checkingEmployee = Boolean(filters.assignedTo && !employees && !employeeError)

  useEffect(() => {
    if (searchText === search) return
    const timer = setTimeout(() => {
      setTaskPage(null)
      setTaskError(false)
      setFilters((current) => ({ ...current, search: searchText, page: 1 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [searchText, search])

  useEffect(() => {
    if (searchText !== filters.search || checkingEmployee) return
    const controller = new AbortController()
    const { sort, search, status, priority, teamId, assignedTo, page, limit } = filters
    const [, sortBy, sortOrder] = SORT_OPTIONS[sort]
    async function loadTasks() {
      try {
        const result = await fetchTaskPage({
          page, limit, sortBy, sortOrder,
          search: search || undefined,
          status: status || undefined,
          priority: priority || undefined,
          teamId: teamId || undefined,
          assignedTo: assignedTo || undefined,
        }, controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.pagination.totalPages)
        if (page > lastPage) {
          setFilters((current) => ({ ...current, page: lastPage }))
          return
        }
        setTaskPage(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setTaskError(true)
        recheckSession(error, dispatch)
      }
    }
    loadTasks()
    return () => controller.abort()
  }, [filters, searchText, checkingEmployee, taskAttempt, dispatch])

  useEffect(() => {
    const controller = new AbortController()
    async function loadEmployees() {
      try {
        const result = teamId
          ? await fetchEmployees(teamId, controller.signal)
          : await fetchOrganizationEmployees(controller.signal)
        if (controller.signal.aborted) return
        setFilters((current) => {
          if (!current.assignedTo || result.some((employee) => employee._id === current.assignedTo)) {
            return current
          }
          return { ...current, assignedTo: '', page: 1 }
        })
        setEmployees(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setFilters((current) => current.assignedTo
          ? { ...current, assignedTo: '', page: 1 }
          : current)
        setEmployeeError(true)
        recheckSession(error, dispatch)
      }
    }
    loadEmployees()
    return () => controller.abort()
  }, [teamId, employeeAttempt, dispatch])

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

  function teamName(id) {
    return teams?.find((team) => team._id === id)?.name ?? 'Team unavailable'
  }

  function reloadTasks() {
    setTaskPage(null)
    setTaskError(false)
    setTaskAttempt((current) => current + 1)
  }

  function changeFilters(changes) {
    setTaskPage(null)
    setTaskError(false)
    setFilters((current) => ({ ...current, page: 1, ...changes }))
  }

  function changeTeam(nextTeamId) {
    setEmployees(null)
    setEmployeeError(false)
    changeFilters({ teamId: nextTeamId })
  }

  function resetFilters() {
    setSearchInput('')
    if (teamId) {
      setEmployees(null)
      setEmployeeError(false)
    }
    changeFilters(DEFAULT_FILTERS)
  }

  function openDialog(action, task) {
    setNotice('')
    setDeleteNotice('')
    setDeleteError(false)
    setDialog({ action, task })
  }

  async function saveTask(fields) {
    try {
      if (dialog.task) {
        await updateTask(dialog.task._id, fields)
      } else {
        const { assignedTo, title, description, status, priority } = fields
        await createTask(assignedTo, { title, description, status, priority })
      }
    } catch (error) {
      recheckSession(error, dispatch)
      throw error
    }
    setNotice(dialog.task ? 'Task updated.' : 'Task created.')
    setDialog(null)
    reloadTasks()
  }

  async function confirmDeletion(event) {
    event.preventDefault()
    if (deleting.current) return
    deleting.current = true
    setDeletePending(true)
    setDeleteError(false)
    try {
      await deleteTask(dialog.task._id)
      setNotice('Task deleted.')
      setDialog(null)
      reloadTasks()
    } catch (error) {
      if (error.response?.status === 404) {
        setDeleteNotice('This task is no longer available.')
        setDialog(null)
        reloadTasks()
      } else {
        setDeleteError(true)
        recheckSession(error, dispatch)
      }
    } finally {
      deleting.current = false
      setDeletePending(false)
    }
  }

  const activeTeamAvailable = teams?.some((team) => team.isActive)
  const currentTask = dialog?.task
  const { data: tasks, pagination } = taskPage ?? {}
  const waitingForSearch = searchText !== search
  const hasFilters = Boolean(search || filters.status || filters.priority || teamId || filters.assignedTo)
  const showPageDetails = !waitingForSearch && !taskError && Boolean(pagination)
  const totalItems = pagination?.totalItems ?? 0
  const firstRecord = totalItems ? (pagination.page - 1) * pagination.limit + 1 : 0
  const lastRecord = totalItems ? Math.min(pagination.page * pagination.limit, totalItems) : 0

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-[2.625rem]">
            Tasks
          </h1>
          <p className="mt-3 text-(--muted)">
            Create, assign and manage work across your teams.
          </p>
        </div>
        <button
          type="button"
          className="action primary"
          disabled={!activeTeamAvailable}
          onClick={() => openDialog('create')}
        >
          <Plus size={16} aria-hidden="true" /> Create task
        </button>
      </div>

      {notice && (
        <p className="mt-4 text-sm font-medium text-emerald-800" role="status">
          {notice}
        </p>
      )}
      {deleteNotice && <p className="form-error mt-4" role="alert">{deleteNotice}</p>}
      {teamError ? (
        <div className="mt-4">
          <p className="form-error" role="alert">
            Could not load teams for task assignments.
          </p>
          <button
            type="button"
            className="action secondary mt-2"
            onClick={() => {
              setTeamError(false)
              setTeamAttempt((current) => current + 1)
            }}
          >
            Retry teams
          </button>
        </div>
      ) : teams && !activeTeamAvailable ? (
        <p className="mt-4 text-sm text-(--muted)">
          An active team is required to create tasks.
        </p>
      ) : teams === null ? (
        <p className="mt-4 text-sm text-(--muted)" role="status">
          Loading teams…
        </p>
      ) : null}

      <section className="mt-5 grid gap-4 rounded border border-(--rule) bg-white p-4" aria-label="Task filters">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
            Search tasks
            <input
              className={fieldClass}
              type="search"
              placeholder="Title or description"
              maxLength={100}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="action secondary"
            disabled={!searchInput}
            onClick={() => {
              setSearchInput('')
              changeFilters({ search: '' })
            }}
          >
            Clear search
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <label className="grid gap-1 text-sm font-semibold">
            Status
            <select className={fieldClass} value={filters.status} onChange={(event) => changeFilters({ status: event.target.value })}>
              <option value="">All statuses</option>
              {Object.entries(TASK_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Priority
            <select className={fieldClass} value={filters.priority} onChange={(event) => changeFilters({ priority: event.target.value })}>
              <option value="">All priorities</option>
              {Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Team
            <select className={fieldClass} value={teamId} disabled={!teams} onChange={(event) => changeTeam(event.target.value)}>
              <option value="">All teams</option>
              {teams?.map((team) => (
                <option key={team._id} value={team._id}>{team.name}{!team.isActive && ' (inactive)'}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Employee
            <select
              className={fieldClass}
              value={employees ? filters.assignedTo : ''}
              disabled={!employees?.length}
              onChange={(event) => changeFilters({ assignedTo: event.target.value })}
            >
              <option value="">
                {employeeError ? 'Employees unavailable' : !employees ? 'Loading employees…' : 'All employees'}
              </option>
              {employees?.map((employee) => (
                <option key={employee._id} value={employee._id}>{employee.name}{!employee.isActive && ' (inactive)'}</option>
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="action secondary" onClick={resetFilters}>Reset filters</button>
          {employeeError && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="form-error" role="alert">Could not load employees.</p>
              <button type="button" className="action secondary" onClick={() => {
                setEmployeeError(false)
                setEmployeeAttempt((current) => current + 1)
              }}>Retry employees</button>
            </div>
          )}
        </div>
      </section>

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Task listing"
      >
        {waitingForSearch ? (
          <p className="p-5 text-sm text-(--muted)" role="status">Searching tasks…</p>
        ) : taskError ? (
          <div className="p-5">
            <p className="form-error" role="alert">
              Could not load tasks.
            </p>
            <button
              className="action secondary mt-3"
              type="button"
              onClick={reloadTasks}
            >
              Retry tasks
            </button>
          </div>
        ) : !tasks ? (
          <p className="p-5 text-sm text-(--muted)" role="status">
            Loading tasks…
          </p>
        ) : tasks.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            {hasFilters ? 'No tasks match your filters.' : 'No tasks yet.'}
          </p>
        ) : (
          <TaskTable
            tasks={tasks}
            teamName={teamName}
            employeeName={employeeName}
            onAction={openDialog}
          />
        )}
        <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-(--rule) p-4" aria-label="Task pagination">
          <label className="flex items-center gap-2 text-sm font-semibold">
            Tasks per page
            <select className={fieldClass} value={filters.limit} onChange={(event) => changeFilters({ limit: Number(event.target.value) })}>
              {[10, 20, 50].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
            </select>
          </label>
          {showPageDetails && (
            <p className="text-sm text-(--muted)" role="status">
              {totalItems === 0
                ? 'Showing 0 of 0 tasks'
                : `Showing ${firstRecord}–${lastRecord} of ${totalItems} tasks · Page ${pagination.page} of ${pagination.totalPages}`}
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

      {dialog?.action === 'view' && (
        <TaskDetails
          task={currentTask}
          teamName={teamName(currentTask.teamId)}
          employeeName={employeeName(currentTask)}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog?.action === 'create' || dialog?.action === 'edit') && (
        <TaskForm
          task={currentTask}
          teams={teams ?? []}
          teamName={teamName(currentTask?.teamId)}
          employeeName={employeeName(currentTask)}
          onSave={saveTask}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.action === 'delete' && (
        <Modal
          title="Delete task"
          busy={deletePending}
          onClose={() => setDialog(null)}
        >
          <form onSubmit={confirmDeletion}>
            <p className="wrap-anywhere text-sm text-(--muted)">
              Permanently delete <strong>{currentTask.title}</strong>? This
              action cannot be undone.
            </p>
            {deleteError && (
              <p className="form-error mt-3" role="alert">
                Could not delete the task. Try again.
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                className="action secondary"
                type="button"
                disabled={deletePending}
                onClick={() => setDialog(null)}
              >
                Cancel
              </button>
              <button
                className="action primary"
                type="submit"
                disabled={deletePending}
              >
                {deletePending ? 'Deleting…' : 'Delete task'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
