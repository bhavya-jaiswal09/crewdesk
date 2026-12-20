import { useState } from 'react'
import { Check, Circle, CircleDot, Layers3, ListChecks } from 'lucide-react'

const statuses = [
  { label: 'To do', Icon: Circle },
  { label: 'In progress', Icon: CircleDot },
  { label: 'Completed', Icon: Check },
]

const tasks = [
  {
    title: 'Review layout options',
    name: 'Jamie Diaz',
    initials: 'JD',
    status: 1,
  },
  {
    title: 'Confirm print quantities',
    name: 'Morgan Lee',
    initials: 'ML',
    status: 0,
  },
  {
    title: 'Prepare draft checklist',
    name: 'Alex Chen',
    initials: 'AC',
    status: 2,
  },
]

export default function TaskPreview() {
  const [status, setStatus] = useState(tasks[0].status)

  return (
    <section
      className="paper-section bg-white"
      id="workspace"
      aria-labelledby="workspace-title"
    >
      <div className="wrap">
        <div className="editorial-heading">
          <div>
            <p className="section-label">Workspace preview</p>
            <h2 id="workspace-title">
              The team list meets the personal checklist.
            </h2>
          </div>
          <p>
            Keep assignments visible to the people who manage them and the
            people doing the work. Try updating Jamie’s sample task.
          </p>
        </div>
        <div className="product-preview">
          <div className="mock-panel min-w-0 overflow-hidden bg-white">
            <header className="mock-header flex items-center gap-2">
              <Layers3 size={16} aria-hidden="true" />
              <strong>Studio North</strong>
              <span>Admin view</span>
            </header>
            <div className="board-content">
              <p className="section-label">Design team</p>
              <h3>Exhibition launch</h3>
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th scope="col">Task</th>
                    <th scope="col">Assignee</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task, index) => {
                    const { label, Icon } =
                      statuses[index === 0 ? status : task.status]
                    return (
                      <tr key={task.title}>
                        <th scope="row">{task.title}</th>
                        <td>
                          <span className="assignee flex items-center">
                            <span className="initials" aria-hidden="true">
                              {task.initials}
                            </span>
                            {task.name}
                          </span>
                        </td>
                        <td>
                          <span
                            className="board-status flex items-center"
                            aria-live={index === 0 ? 'polite' : undefined}
                          >
                            <Icon size={14} aria-hidden="true" />
                            {label}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <div className="mock-panel min-w-0 overflow-hidden bg-white">
            <header className="mock-header flex items-center gap-2">
              <ListChecks size={16} aria-hidden="true" />
              <strong>My tasks</strong>
              <span>Employee view</span>
            </header>
            <div className="employee-body">
              <span className="initials" aria-hidden="true">
                JD
              </span>
              <p className="section-label">Jamie Diaz · Design</p>
              <h3>{tasks[0].title}</h3>
              <p>
                Compare the two floor plans and flag any gaps before the review.
              </p>
              <label htmlFor="sample-status">Task status</label>
              <select
                id="sample-status"
                value={status}
                onChange={(event) => setStatus(Number(event.target.value))}
              >
                {statuses.map(({ label }, index) => (
                  <option key={label} value={index}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <p className="preview-note">Illustrative workspace with sample data</p>
      </div>
    </section>
  )
}
