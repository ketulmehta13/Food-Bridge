// Dashed box for "nothing here yet" messages, with an optional action (link/button).
//   <EmptyState title="No claims yet" action={<Link to="/ngo/donations">Find food</Link>}>Text</EmptyState>
export default function EmptyState({ title, children, action }) {
  return (
    <div className="rounded-lg border border-dashed border-gray-300 bg-white px-4 py-8 text-center sm:p-8">
      <p className="font-medium text-gray-900">{title}</p>
      {children && <div className="mt-1 text-sm text-gray-600">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
