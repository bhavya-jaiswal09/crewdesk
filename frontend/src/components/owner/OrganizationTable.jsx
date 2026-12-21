import { generatePath, Link } from 'react-router-dom'
import { OWNER_ORGANIZATION_DETAILS_PATH } from '../../routes/roleDestinations'
import OrganizationStatus from './OrganizationStatus'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function OrganizationDate({ value }) {
  if (!value) return 'Unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : dateFormat.format(date)
}

export default function OrganizationTable({ organizations, onEdit }) {
  return (
    <div
      className="overflow-x-auto"
      role="region"
      aria-label="Organizations table"
      tabIndex={0}
    >
      <table className="w-full min-w-112 text-left text-sm">
        <thead className="border-b border-(--rule) bg-brand-cream/60 text-(--muted)">
          <tr>
            <th className="px-4 py-3 font-semibold" scope="col">
              Organization
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Status
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Created
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-(--rule)">
          {organizations.map((organization) => (
            <tr key={organization._id}>
              <th
                className="max-w-64 wrap-anywhere px-4 py-4 font-semibold"
                scope="row"
              >
                {organization.name}
              </th>
              <td className="px-4 py-4">
                <OrganizationStatus active={organization.isActive} />
              </td>
              <td className="px-4 py-4">
                <OrganizationDate value={organization.createdAt} />
              </td>
              <td className="px-4 py-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Link
                    className="text-(--accent) underline underline-offset-4"
                    aria-label={`View ${organization.name}`}
                    to={generatePath(OWNER_ORGANIZATION_DETAILS_PATH, {
                      organizationId: organization._id,
                    })}
                  >
                    View
                  </Link>
                  <button
                    type="button"
                    className="text-(--accent) underline underline-offset-4"
                    aria-label={`Edit ${organization.name}`}
                    onClick={() => onEdit(organization)}
                  >
                    Edit
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
