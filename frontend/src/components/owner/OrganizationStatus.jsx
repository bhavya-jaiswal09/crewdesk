export default function OrganizationStatus({ active }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`size-2 shrink-0 rounded-full ${active ? 'bg-emerald-600' : 'bg-stone-400'}`}
        aria-hidden="true"
      />
      {active ? 'Active' : 'Inactive'}
    </span>
  )
}
