import { TASK_STATUS_LABELS } from '../../services/adminService'

const dotColors = {
  todo: 'bg-amber-500',
  'in-progress': 'bg-blue-500',
  completed: 'bg-emerald-600',
}

export default function TaskStatus({ status }) {
  const label = TASK_STATUS_LABELS[status]
  if (!label) return 'Unavailable'
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`size-2 shrink-0 rounded-full ${dotColors[status]}`}
        aria-hidden="true"
      />
      {label}
    </span>
  )
}
