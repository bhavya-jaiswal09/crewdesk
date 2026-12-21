import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { OWNER_ORGANIZATIONS_PATH } from '../../routes/roleDestinations'
import OrganizationStatus from './OrganizationStatus'

export default function RecentOrganizations({ organizations, error, onRetry }) {
  return (
    <section
      className="mt-8 rounded border border-(--rule) bg-white"
      aria-labelledby="recent-organizations"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
        <h2 id="recent-organizations" className="text-lg font-semibold">
          Recent organizations
        </h2>
        <Link
          to={OWNER_ORGANIZATIONS_PATH}
          className="inline-flex items-center gap-1 text-sm font-medium text-(--accent) underline-offset-4 hover:underline"
        >
          View all organizations <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>

      {error ? (
        <div className="border-t border-(--rule) p-5">
          <p className="form-error" role="alert">
            Could not load recent organizations.
          </p>
          <button
            className="action secondary mt-3"
            type="button"
            onClick={onRetry}
          >
            Retry recent organizations
          </button>
        </div>
      ) : organizations === null ? (
        <p
          className="border-t border-(--rule) p-5 text-sm text-(--muted)"
          role="status"
        >
          Loading recent organizations…
        </p>
      ) : organizations.length === 0 ? (
        <p className="border-t border-(--rule) p-5 text-sm text-(--muted)">
          No organizations yet.
        </p>
      ) : (
        <table
          className="w-full table-fixed border-collapse text-left text-xs sm:text-sm"
          aria-labelledby="recent-organizations"
        >
          <thead className="border-y border-(--rule) bg-brand-cream/60 text-(--muted)">
            <tr>
              <th
                className="w-[35%] px-3 py-3 font-semibold sm:px-5"
                scope="col"
              >
                Organization
              </th>
              <th
                className="w-2/5 wrap-anywhere px-2 py-3 font-semibold sm:px-5"
                scope="col"
              >
                Administrators
              </th>
              <th className="px-2 py-3 font-semibold sm:px-5" scope="col">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--rule)">
            {organizations.map((organization) => (
              <tr key={organization._id}>
                <th
                  className="wrap-anywhere px-3 py-4 font-semibold sm:px-5"
                  scope="row"
                >
                  {organization.name}
                </th>
                <td className="px-2 py-4 tabular-nums sm:px-5">
                  {organization.adminCount}
                </td>
                <td className="px-2 py-4 sm:px-5">
                  <OrganizationStatus active={organization.isActive} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
