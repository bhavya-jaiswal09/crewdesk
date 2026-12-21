import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import TeamDialog from '../../components/admin/TeamDialog'
import {
  createTeam,
  deactivateTeam,
  fetchTeams,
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

function formatDate(value) {
  if (!value) return 'Unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : dateFormat.format(date)
}

export default function TeamsPage() {
  const dispatch = useDispatch()
  const [teams, setTeams] = useState(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadTeams() {
      try {
        const data = await fetchTeams(controller.signal)
        if (!controller.signal.aborted) setTeams(data)
      } catch (requestError) {
        if (controller.signal.aborted) return
        setError(true)
        recheckSession(requestError, dispatch)
      }
    }

    loadTeams()
    return () => controller.abort()
  }, [attempt, dispatch])

  function reloadTeams() {
    setError(false)
    setAttempt((current) => current + 1)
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
      else await updateTeam(team._id, name)
    } catch (requestError) {
      recheckSession(requestError, dispatch)
      throw requestError
    }

    setDialog(null)
    setNotice(SUCCESS_MESSAGES[action])
    reloadTeams()
  }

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

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Team listing"
      >
        {error ? (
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
        ) : teams === null ? (
          <p role="status" className="p-5 text-sm text-(--muted)">
            Loading teams…
          </p>
        ) : teams.length === 0 ? (
          <p className="p-5 text-sm text-(--muted)">
            No teams yet. Create a team to get started.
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
