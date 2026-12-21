import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import OrganizationForm from '../../components/owner/OrganizationForm'
import OrganizationTable from '../../components/owner/OrganizationTable'
import {
  createOrganization,
  fetchOrganizations,
  updateOrganization,
} from '../../services/ownerService'
import { recheckSession } from '../../store/sessionSlice'

const PAGE_SIZE = 10

export default function OrganizationsPage() {
  const dispatch = useDispatch()
  const [page, setPage] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [organizations, setOrganizations] = useState(null)
  const [listError, setListError] = useState('')
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    const controller = new AbortController()

    async function loadOrganizations() {
      try {
        const data = await fetchOrganizations(
          page,
          PAGE_SIZE,
          controller.signal,
        )
        if (!controller.signal.aborted) setOrganizations(data)
      } catch (error) {
        if (controller.signal.aborted) return
        setListError('Could not load organizations. Try again.')
        recheckSession(error, dispatch)
      }
    }

    loadOrganizations()
    return () => controller.abort()
  }, [page, attempt, dispatch])

  function goToPage(nextPage) {
    setListError('')
    setOrganizations(null)
    setPage(nextPage)
  }

  function refreshList() {
    setListError('')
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

      <section
        className="mt-5 rounded border border-(--rule) bg-white"
        aria-label="Organization listing"
      >
        {listError && (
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
        )}
        {!listError && organizations === null && (
          <p role="status" className="p-5 text-sm text-(--muted)">
            Loading organizations…
          </p>
        )}
        {organizations?.length === 0 && (
          <p className="p-5 text-sm text-(--muted)">
            {page === 0
              ? 'No organizations yet.'
              : 'No more organizations on this page.'}
          </p>
        )}
        {organizations?.length > 0 && (
          <OrganizationTable
            organizations={organizations}
            onEdit={(organization) => {
              setNotice('')
              setDialog({ type: 'form', organization })
            }}
          />
        )}

        {(page > 0 || organizations?.length > 0) && (
          <nav
            aria-label="Organization pages"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-(--rule) px-4 py-3"
          >
            <p className="text-sm text-(--muted)">Page {page + 1}</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="action secondary disabled:cursor-default! disabled:border-(--rule)! disabled:bg-brand-cream disabled:text-(--muted)"
                disabled={page === 0}
                onClick={() => goToPage(page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="action secondary disabled:cursor-default! disabled:border-(--rule)! disabled:bg-brand-cream disabled:text-(--muted)"
                disabled={
                  Boolean(listError) || organizations?.length !== PAGE_SIZE
                }
                onClick={() => goToPage(page + 1)}
              >
                Next
              </button>
            </div>
          </nav>
        )}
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
