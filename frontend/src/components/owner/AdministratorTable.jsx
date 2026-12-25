import OrganizationStatus from './OrganizationStatus'
import { OrganizationDate } from './OrganizationTable'

export default function AdministratorTable({ administrators, onChangeStatus, showOrganization = false }) {
  return (
    <div
      className="overflow-x-auto"
      role="region"
      aria-label="Administrators table"
      tabIndex={0}
    >
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead className="border-y border-(--rule) bg-brand-cream/60 text-(--muted)">
          <tr>
            <th className="px-4 py-3 font-semibold" scope="col">
              Name
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Email address
            </th>
            {showOrganization && <th className="px-4 py-3 font-semibold" scope="col">Organization</th>}
            <th className="px-4 py-3 font-semibold" scope="col">
              Account status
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
          {administrators.map((administrator) => {
            const action = administrator.isActive ? 'Deactivate' : 'Activate'
            return (
              <tr key={administrator._id}>
                <th
                  className="max-w-48 wrap-anywhere px-4 py-4 font-semibold"
                  scope="row"
                >
                  {administrator.name}
                </th>
                <td className="max-w-64 wrap-anywhere px-4 py-4">
                  {administrator.email}
                </td>
                {showOrganization && (
                  <td className="max-w-48 wrap-anywhere px-4 py-4">
                    {administrator.organizationName ?? 'Organization unavailable'}
                    {administrator.organizationIsActive === false && ' (inactive)'}
                  </td>
                )}
                <td className="px-4 py-4">
                  <OrganizationStatus active={administrator.isActive} />
                </td>
                <td className="px-4 py-4">
                  <OrganizationDate value={administrator.createdAt} />
                </td>
                <td className="px-4 py-4">
                  <button
                    type="button"
                    className="text-(--accent) underline underline-offset-4"
                    aria-label={`${action} ${administrator.name}`}
                    onClick={() => onChangeStatus(administrator)}
                  >
                    {action}
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
