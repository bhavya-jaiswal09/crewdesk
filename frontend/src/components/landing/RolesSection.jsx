import { Building2, ListChecks, UsersRound } from 'lucide-react'
import studioTable from '../../assets/studio-table.jpg'

const roles = [
  {
    label: 'Platform owners',
    title: 'Set up each organization.',
    description:
      'Create an organization, provision its admin, and manage access from the platform level.',
    Icon: Building2,
  },
  {
    label: 'Organization admins',
    title: 'Give people a clear next task.',
    description:
      'Build teams, add employees, and describe what needs doing, who owns it, and how urgent it is.',
    Icon: UsersRound,
  },
  {
    label: 'Employees',
    title: 'Keep your assignments current.',
    description:
      'Open your own task list and update the status as you pick up or finish an assignment.',
    Icon: ListChecks,
  },
]

export default function RolesSection() {
  return (
    <section
      className="wrap roles-section"
      id="roles"
      aria-labelledby="roles-title"
    >
      <div className="roles-intro">
        <div>
          <p className="section-label">From setup to handoff</p>
          <h2 id="roles-title">
            Three roles.
            <br />A clear handoff.
          </h2>
          <p className="editorial-lead">
            A workspace starts with the platform owner. The organization admin
            brings in the team, and each employee can see and update their own
            assignments.
          </p>
        </div>
        <img
          className="h-auto w-full object-cover"
          src={studioTable}
          alt="Two people reviewing drawings together at a studio table"
          loading="lazy"
          width="1536"
          height="1024"
        />
      </div>
      <ol className="role-grid">
        {roles.map(({ label, title, description, Icon }) => (
          <li key={label}>
            <Icon size={21} aria-hidden="true" />
            <p className="section-label">{label}</p>
            <h3>{title}</h3>
            <p>{description}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
