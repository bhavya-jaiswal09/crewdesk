const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function formatDate(value) {
  const date = value ? new Date(value) : null
  return !date || Number.isNaN(date.getTime())
    ? 'Unavailable'
    : dateFormat.format(date)
}

export default function EmployeeTable({
  employees,
  activeTeams,
  onAction,
}) {
  return (
    <div
      className="overflow-x-auto"
      role="region"
      aria-label="Employees table"
      tabIndex={0}
    >
      <table className="w-full min-w-[42rem] text-left text-sm">
        <thead className="border-b border-(--rule) bg-brand-cream/60 text-(--muted)">
          <tr>
            <th className="px-4 py-3 font-semibold" scope="col">
              Employee name
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Email address
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Assigned team
            </th>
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
          {employees.map((employee) => (
            <tr key={employee._id}>
              <th
                className="max-w-48 wrap-anywhere px-4 py-4 font-semibold"
                scope="row"
              >
                {employee.name}
              </th>
              <td className="max-w-64 wrap-anywhere px-4 py-4">
                {employee.email}
              </td>
              <td className="max-w-48 wrap-anywhere px-4 py-4">
                {employee.teamName ?? 'Team unavailable'}
              </td>
              <td className="px-4 py-4">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`size-2 shrink-0 rounded-full ${employee.isActive ? 'bg-emerald-600' : 'bg-stone-400'}`}
                    aria-hidden="true"
                  />
                  {employee.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="px-4 py-4">{formatDate(employee.createdAt)}</td>
              <td className="px-4 py-4">
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {activeTeams.some((team) => team._id !== employee.teamId) && (
                    <button
                      type="button"
                      className="text-(--accent) underline underline-offset-4"
                      aria-label={`Transfer ${employee.name}`}
                      onClick={() => onAction('transfer', employee)}
                    >
                      Transfer
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-(--accent) underline underline-offset-4"
                    aria-label={`${employee.isActive ? 'Deactivate' : 'Reactivate'} ${employee.name}`}
                    onClick={() =>
                      onAction(
                        employee.isActive ? 'deactivate' : 'reactivate',
                        employee,
                      )
                    }
                  >
                    {employee.isActive ? 'Deactivate' : 'Reactivate'}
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
