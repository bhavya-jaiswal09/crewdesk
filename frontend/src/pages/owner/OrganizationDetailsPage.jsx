import { ArrowLeft, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import Modal from '../../components/common/Modal'
import AdministratorForm from '../../components/owner/AdministratorForm'
import AdministratorTable from '../../components/owner/AdministratorTable'
import OrganizationForm from '../../components/owner/OrganizationForm'
import OrganizationStatus from '../../components/owner/OrganizationStatus'
import { OrganizationDate } from '../../components/owner/OrganizationTable'
import { OWNER_ORGANIZATIONS_PATH } from '../../routes/roleDestinations'
import {
  activateAdministrator,
  createAdministrator,
  deactivateAdministrator,
  fetchAdministrators,
  fetchOrganization,
  updateOrganization,
} from '../../services/ownerService'
import { recheckSession } from '../../store/sessionSlice'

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
  const [administrators, setAdministrators] = useState(null)
  const [administratorError, setAdministratorError] = useState('')
  const [administratorAttempt, setAdministratorAttempt] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const canLoadAdministrators = Boolean(organization)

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

    async function loadAdministrators() {
      try {
        const data = await fetchAdministrators(id, controller.signal)
        if (!controller.signal.aborted) setAdministrators(data)
      } catch (error) {
        if (controller.signal.aborted) return
        setAdministratorError('Could not load the administrators. Try again.')
        recheckSession(error, dispatch)
      }
    }

    loadAdministrators()
    return () => controller.abort()
  }, [administratorAttempt, canLoadAdministrators, dispatch, id])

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
    setAdministratorAttempt((attempt) => attempt + 1)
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
              {administrators && !administratorError && (
                <div>
                  <dt className="text-(--muted)">Administrators</dt>
                  <dd className="mt-1 tabular-nums">
                    {administrators.length.toLocaleString()}
                  </dd>
                </div>
              )}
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
            {administratorError && (
              <div className="border-t border-(--rule) p-4">
                <p role="alert" className="form-error">
                  {administratorError}
                </p>
                <button
                  className="action secondary mt-3"
                  type="button"
                  onClick={retryAdministrators}
                >
                  Retry administrators
                </button>
              </div>
            )}
            {!administratorError && administrators === null && (
              <p
                role="status"
                className="border-t border-(--rule) p-4 text-sm text-(--muted)"
              >
                Loading administrators…
              </p>
            )}
            {!administratorError && administrators?.length === 0 && (
              <p className="border-t border-(--rule) p-4 text-sm text-(--muted)">
                This organization has no administrators yet.
              </p>
            )}
            {administrators?.length > 0 && (
              <AdministratorTable
                administrators={administrators}
                onChangeStatus={(administrator) => {
                  setNotice('')
                  setDialog({ type: 'status', administrator })
                }}
              />
            )}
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
          onCreated={() => finishAdministratorChange('Administrator added.')}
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

function AdministratorStatusDialog({ administrator, onClose, onSaved }) {
  const dispatch = useDispatch()
  const submitting = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const action = administrator.isActive ? 'Deactivate' : 'Activate'

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    setError('')

    try {
      if (administrator.isActive)
        await deactivateAdministrator(administrator._id)
      else await activateAdministrator(administrator._id)
      onSaved(
        administrator.isActive
          ? 'Administrator deactivated.'
          : 'Administrator activated.',
      )
    } catch (requestError) {
      recheckSession(requestError, dispatch)
      setError('Could not change the account status. Try again.')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal title={`${action} administrator`} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <p className="wrap-anywhere text-sm text-(--muted)">
          {action} the account for {administrator.name} ({administrator.email})?
        </p>
        {error && (
          <p role="alert" className="form-error mt-3">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="action secondary"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="action primary" disabled={saving}>
            {saving ? 'Saving…' : `${action} administrator`}
          </button>
        </div>
      </form>
    </Modal>
  )
}
