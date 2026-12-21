import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import EmployeeForm from '../../components/admin/EmployeeForm'
import EmployeeTable from '../../components/admin/EmployeeTable'
import {
  createEmployee,
  deactivateEmployee,
  fetchEmployees,
  fetchTeams,
  reactivateEmployee,
  transferEmployee,
} from '../../services/adminService'
import { recheckSession } from '../../store/sessionSlice'

export default function EmployeesPage() {
  const dispatch = useDispatch()
  const [teams, setTeams] = useState(null)
  const [teamError, setTeamError] = useState(false)
  const [teamAttempt, setTeamAttempt] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const [employeeResult, setEmployeeResult] = useState(null)
  const [employeeAttempt, setEmployeeAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')

  const selectedTeam =
    teams?.find((team) => team._id === selectedId) ?? teams?.[0]
  const teamId = selectedTeam?._id
  const activeTeams = teams?.filter((team) => team.isActive) ?? []
  const destinationTeams = activeTeams.filter((team) => team._id !== teamId)
  const currentResult =
    employeeResult?.teamId === teamId ? employeeResult : null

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
    if (!teamId) return
    const controller = new AbortController()

    async function loadEmployees() {
      try {
        const employees = await fetchEmployees(teamId, controller.signal)
        if (!controller.signal.aborted) setEmployeeResult({ teamId, employees })
      } catch (error) {
        if (controller.signal.aborted) return
        setEmployeeResult({ teamId, error: true })
        recheckSession(error, dispatch)
      }
    }

    loadEmployees()
    return () => controller.abort()
  }, [teamId, employeeAttempt, dispatch])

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
        setSelectedId(destinationId)
        success = 'Employee added.'
      } else if (action === 'transfer') {
        await transferEmployee(employee._id, values.teamId)
        const destination = destinationTeams.find(
          (team) => team._id === values.teamId,
        )
        success = `Employee transferred to ${destination.name}.`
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

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Employee listing"
      >
        {teamError ? (
          <div className="p-5">
            <p className="form-error" role="alert">
              Could not load teams.
            </p>
            <button
              type="button"
              className="action secondary mt-3"
              onClick={() => {
                setTeamError(false)
                setTeamAttempt((attempt) => attempt + 1)
              }}
            >
              Retry teams
            </button>
          </div>
        ) : teams === null ? (
          <p className="p-5 text-sm text-(--muted)" role="status">
            Loading teams…
          </p>
        ) : !selectedTeam ? (
          <p className="p-5 text-sm text-(--muted)">
            No teams yet. Create a team before adding employees.
          </p>
        ) : (
          <>
            <div className="border-b border-(--rule) p-4 sm:px-5">
              <label
                htmlFor="employee-team-filter"
                className="block text-sm font-semibold"
              >
                Team
              </label>
              <select
                id="employee-team-filter"
                value={teamId}
                className="mt-2 w-full rounded border border-(--rule) bg-white px-3 py-2 text-sm sm:max-w-xs"
                onChange={(event) => {
                  setSelectedId(event.target.value)
                  setEmployeeResult(null)
                  setNotice('')
                }}
              >
                {teams.map((team) => (
                  <option key={team._id} value={team._id}>
                    {team.name}
                    {team.isActive ? '' : ' (Inactive)'}
                  </option>
                ))}
              </select>
              {!activeTeams.length && (
                <p className="mt-2 text-sm text-(--muted)">
                  An active team is required to add employees.
                </p>
              )}
            </div>

            {currentResult?.error ? (
              <div className="p-5">
                <p className="form-error" role="alert">
                  Could not load employees for this team.
                </p>
                <button
                  type="button"
                  className="action secondary mt-3"
                  onClick={reloadEmployees}
                >
                  Retry employees
                </button>
              </div>
            ) : !currentResult ? (
              <p className="p-5 text-sm text-(--muted)" role="status">
                Loading employees…
              </p>
            ) : currentResult.employees.length === 0 ? (
              <p className="p-5 text-sm text-(--muted)">
                This team has no employees yet.
              </p>
            ) : (
              <EmployeeTable
                employees={currentResult.employees}
                teamName={selectedTeam.name}
                canTransfer={destinationTeams.length > 0}
                onAction={openDialog}
              />
            )}
          </>
        )}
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
