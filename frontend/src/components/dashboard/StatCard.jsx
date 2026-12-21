export default function StatCard({ label, value, icon: Icon, loading }) {
  return (
    <div className="min-w-0 rounded border border-(--rule) bg-white p-5">
      <dt className="flex items-center gap-2 text-sm font-medium text-(--muted)">
        <Icon
          size={18}
          className="shrink-0 text-(--accent)"
          aria-hidden="true"
        />
        {label}
      </dt>
      <dd className="mt-4 text-3xl font-semibold tabular-nums">
        {loading ? (
          <span
            className="block h-9 w-14 rounded bg-brand-cream"
            aria-hidden="true"
          />
        ) : (
          (value?.toLocaleString() ?? (
            <span className="text-sm font-normal text-(--muted)">
              Unavailable
            </span>
          ))
        )}
      </dd>
    </div>
  )
}
