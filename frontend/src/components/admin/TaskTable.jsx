import { TASK_PRIORITY_LABELS } from '../../services/adminService'
import TaskStatus from './TaskStatus'

export default function TaskTable({ tasks, teamName, employeeName, onAction }) {
  return (
    <div
      className="overflow-x-auto"
      role="region"
      aria-label="Tasks table"
      tabIndex={0}
    >
      <table className="w-full min-w-[43rem] text-left text-sm">
        <thead className="border-b border-(--rule) bg-brand-cream/60 text-(--muted)">
          <tr>
            <th className="px-4 py-3 font-semibold" scope="col">
              Task title
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Assigned team
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Assigned employee
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Status
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Priority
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
                scope="row"
                className="max-w-56 wrap-anywhere px-4 py-4 font-semibold"
              >
                {task.title}
              </th>
              <td className="max-w-40 wrap-anywhere px-4 py-4">
                {teamName(task.teamId)}
              </td>
              <td className="max-w-44 wrap-anywhere px-4 py-4">
                {employeeName(task.assignedTo)}
              </td>
              <td className="px-4 py-4">
                <TaskStatus status={task.status} />
              </td>
              <td className="px-4 py-4">
                {TASK_PRIORITY_LABELS[task.priority] ?? 'Unavailable'}
              </td>
              <td className="px-4 py-4">
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  <button
                    type="button"
                    className="text-(--accent) underline underline-offset-4"
                    aria-label={`View ${task.title}`}
                    onClick={() => onAction('view', task)}
                  >
                    View
                  </button>
                  <button
                    type="button"
                    className="text-(--accent) underline underline-offset-4"
                    aria-label={`Edit ${task.title}`}
                    onClick={() => onAction('edit', task)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="text-(--accent) underline underline-offset-4"
                    aria-label={`Delete ${task.title}`}
                    onClick={() => onAction('delete', task)}
                  >
                    Delete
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
