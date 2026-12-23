import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import TaskStatus from '../../components/admin/TaskStatus'
import EmployeeTaskDetails from '../../components/employee/EmployeeTaskDetails'
import EmployeeTaskStatusDialog from '../../components/employee/EmployeeTaskStatusDialog'
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '../../services/adminService'
import { fetchEmployeeTaskPage } from '../../services/employeeService'
import { recheckSession } from '../../store/sessionSlice'

const SORT_OPTIONS = {
  newest: ['Newest first', 'createdAt', 'desc'],
  oldest: ['Oldest first', 'createdAt', 'asc'],
  updated: ['Recently updated', 'updatedAt', 'desc'],
  titleAsc: ['Title A–Z', 'title', 'asc'],
  titleDesc: ['Title Z–A', 'title', 'desc'],
}
const DEFAULT_FILTERS = {
  search: '', status: '', priority: '', sort: 'newest', page: 1, limit: 10,
}
const fieldClass = 'min-w-0 rounded border border-(--rule) bg-white px-3 py-2'

export default function MyTasksPage() {
  const dispatch = useDispatch()
  const [taskPage, setTaskPage] = useState(null)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [selectedTask, setSelectedTask] = useState(null)
  const [statusTask, setStatusTask] = useState(null)
  const [notice, setNotice] = useState('')
  const searchText = searchInput.trim()
  const searchTooLong = searchText.length > 100
  const waitingForSearch = searchText !== filters.search

  useEffect(() => {
    if (searchTooLong || !waitingForSearch) return
    const timer = setTimeout(() => {
      setTaskPage(null)
      setError(false)
      setLoading(true)
      setFilters((current) => ({ ...current, search: searchText, page: 1 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [searchText, searchTooLong, waitingForSearch])

  useEffect(() => {
    if (waitingForSearch) return
    const controller = new AbortController()
    const { search, status, priority, sort, page, limit } = filters
    const [, sortBy, sortOrder] = SORT_OPTIONS[sort]

    async function loadTasks() {
      try {
        const result = await fetchEmployeeTaskPage({
          page, limit, sortBy, sortOrder,
          search: search || undefined,
          status: status || undefined,
          priority: priority || undefined,
        }, controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, result.pagination.totalPages)
        if (page > lastPage) {
          setTaskPage(null)
          setLoading(true)
          setFilters((current) => ({ ...current, page: lastPage }))
          return
        }
        setTaskPage(result)
        setError(false)
        setLoading(false)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setError(true)
        setLoading(false)
        recheckSession(requestError, dispatch)
      }
    }

    loadTasks()
    return () => controller.abort()
  }, [filters, waitingForSearch, attempt, dispatch])

  function reloadTasks() {
    setError(false)
    setLoading(true)
    setAttempt((current) => current + 1)
  }

  function changeFilters(changes) {
    setTaskPage(null)
    setError(false)
    setLoading(true)
    setFilters((current) => ({ ...current, page: 1, ...changes }))
  }

  function handleStatusSaved() {
    setTaskPage(null)
    setStatusTask(null)
    setNotice('Task status updated.')
    reloadTasks()
  }

  const { data: tasks, pagination } = taskPage ?? {}
  const hasFilters = Boolean(filters.search || filters.status || filters.priority)
  const showPageDetails = !waitingForSearch && !loading && !error && Boolean(pagination)
  const totalItems = pagination?.totalItems ?? 0
  const firstRecord = totalItems ? (pagination.page - 1) * pagination.limit + 1 : 0
  const lastRecord = totalItems ? Math.min(pagination.page * pagination.limit, totalItems) : 0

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

      <section className="mt-5 grid gap-4 rounded border border-(--rule) bg-white p-4" aria-label="Task filters">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
            Search tasks
            <input
              className={fieldClass}
              type="search"
              placeholder="Title or description"
              value={searchInput}
              aria-invalid={searchTooLong}
              aria-describedby={searchTooLong ? 'task-search-error' : undefined}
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
        {searchTooLong && (
          <p id="task-search-error" className="form-error" role="alert">
            Search must be at most 100 characters after trimming.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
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
        aria-label="Assigned tasks"
      >
        {!waitingForSearch && error && (
          <div className="p-5">
            <p className="form-error" role="alert">
              {!tasks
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
        {waitingForSearch ? null : loading ? (
          <p className="p-5 text-sm text-(--muted)" role="status">
            Loading your assigned tasks…
          </p>
        ) : !tasks ? null : tasks.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            {hasFilters ? 'No tasks match your filters.' : 'No tasks have been assigned to you yet.'}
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
