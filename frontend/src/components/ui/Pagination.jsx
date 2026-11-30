import Button from '@/components/ui/Button.jsx';

// Previous / Next with "Page X of Y". Renders nothing for a single page.
//   <Pagination page={2} totalPages={5} onChange={(p) => ...} disabled={loading} />
export default function Pagination({ page, totalPages, onChange, disabled = false }) {
  if (!totalPages || totalPages <= 1) return null;
  return (
    <nav className="mt-6 flex items-center justify-center gap-2 sm:gap-3" aria-label="Pages">
      <Button variant="secondary" disabled={page <= 1 || disabled} onClick={() => onChange(page - 1)}>
        ← <span className="hidden sm:inline">Previous</span>
      </Button>
      <span className="text-sm text-gray-600">
        Page {page} of {totalPages}
      </span>
      <Button variant="secondary" disabled={page >= totalPages || disabled} onClick={() => onChange(page + 1)}>
        <span className="hidden sm:inline">Next</span> →
      </Button>
    </nav>
  );
}
