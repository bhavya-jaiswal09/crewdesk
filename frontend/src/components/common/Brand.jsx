import { Layers3 } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function Brand() {
  return (
    <Link
      className="brand inline-flex w-fit items-center gap-2 whitespace-nowrap"
      to="/"
      aria-label="CrewDesk home"
    >
      <span className="grid place-items-center">
        <Layers3 size={18} aria-hidden="true" />
      </span>
      CrewDesk
    </Link>
  )
}
