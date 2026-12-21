import { Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import Modal from '../../components/common/Modal'
import TaskDetails from '../../components/admin/TaskDetails'
import TaskForm from '../../components/admin/TaskForm'
import TaskTable from '../../components/admin/TaskTable'
import {
  createTask,
  deleteTask,
  fetchTasks,
  fetchTeams,
  updateTask,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'

export default function TasksPage() {
  const dispatch = useDispatch()
  const [tasks, setTasks] = useState(null)
  const [taskError, setTaskError] = useState(false)
  const [taskAttempt, setTaskAttempt] = useState(0)
  const [teams, setTeams] = useState(null)
  const [teamError, setTeamError] = useState(false)
  const [teamAttempt, setTeamAttempt] = useState(0)
  const [employeeNames, setEmployeeNames] = useState({})
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const [deletePending, setDeletePending] = useState(false)
  const [deleteError, setDeleteError] = useState(false)
  const deleting = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    async function loadTasks() {
      try {
        const result = await fetchTasks(controller.signal)
        if (!controller.signal.aborted) setTasks(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setTaskError(true)
        recheckSession(error, dispatch)
      }
    }
    loadTasks()
    return () => controller.abort()
  }, [taskAttempt, dispatch])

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

  const rememberEmployees = useCallback((employees) => {
    setEmployeeNames((current) => ({
      ...current,
      ...Object.fromEntries(employees.map(({ _id, name }) => [_id, name])),
    }))
  }, [])

  function teamName(id) {
    return teams?.find((team) => team._id === id)?.name ?? 'Team unavailable'
  }

  function employeeName(id) {
    return id ? (employeeNames[id] ?? 'Name unavailable') : 'Unassigned'
  }

  function reloadTasks() {
    setTaskError(false)
    setTaskAttempt((current) => current + 1)
  }

  function openDialog(action, task) {
    setNotice('')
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
      setDeleteError(true)
      recheckSession(error, dispatch)
    } finally {
      deleting.current = false
      setDeletePending(false)
    }
  }

  const activeTeamAvailable = teams?.some((team) => team.isActive)
  const currentTask = dialog?.task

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

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Task listing"
      >
        {taskError ? (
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
        ) : tasks === null ? (
          <p className="p-5 text-sm text-(--muted)" role="status">
            Loading tasks…
          </p>
        ) : tasks.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">No tasks yet.</p>
        ) : (
          <TaskTable
            tasks={tasks}
            teamName={teamName}
            employeeName={employeeName}
            onAction={openDialog}
          />
        )}
      </section>

      {dialog?.action === 'view' && (
        <TaskDetails
          task={currentTask}
          teamName={teamName(currentTask.teamId)}
          employeeName={employeeName(currentTask.assignedTo)}
          employeeKnown={Boolean(employeeNames[currentTask.assignedTo])}
          onEmployeesLoaded={rememberEmployees}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog?.action === 'create' || dialog?.action === 'edit') && (
        <TaskForm
          task={currentTask}
          teams={teams ?? []}
          teamName={teamName(currentTask?.teamId)}
          employeeName={employeeName(currentTask?.assignedTo)}
          onEmployeesLoaded={rememberEmployees}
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
