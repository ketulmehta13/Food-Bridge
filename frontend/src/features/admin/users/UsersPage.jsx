import { useState } from 'react';
import useAsync from '@/hooks/useAsync.js';
import Card from '@/components/ui/Card.jsx';
import Button from '@/components/ui/Button.jsx';
import Input from '@/components/ui/Input.jsx';
import Select from '@/components/ui/Select.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import { getErrorMessage } from '@/utils/apiError.js';
import { formatDateTime, label } from '@/utils/format.js';
import { getUsers, suspendUser, restoreUser } from './users.api.js';

const TYPE_OPTIONS = [
  { value: 'DONOR', label: 'Donors' },
  { value: 'NGO', label: 'NGOs' },
  { value: 'ADMIN', label: 'Admins' },
];
const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
];
const MIN_REASON = 5;

// Admin: every user, with filters; suspend (with a reason) or restore. Owner: Ketul.
export default function UsersPage() {
  const [filters, setFilters] = useState({ type: '', status: '', q: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');

  const { data, error, loading, reload } = useAsync(() => {
    const params = { page, limit: 20 };
    for (const [key, value] of Object.entries(filters)) if (value) params[key] = value;
    return getUsers(params);
  }, [filters, page]);

  const setFilter = (key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
    setNotice('');
  };

  const onSearch = (e) => {
    e.preventDefault();
    setFilter('q', search.trim());
  };

  const onChanged = (message) => {
    setNotice(message);
    reload();
  };

  const items = data?.items ?? [];

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">Users</h1>
      <p className="mt-1 text-sm text-gray-600">
        A suspended user is logged out and blocked straight away, until an admin restores them.
      </p>

      <form onSubmit={onSearch} className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <Input
          label="Search"
          placeholder="Name, email or organisation"
          value={search}
          maxLength={100}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          label="Type"
          placeholder="All types"
          options={TYPE_OPTIONS}
          value={filters.type}
          onChange={(e) => setFilter('type', e.target.value)}
        />
        <Select
          label="Status"
          placeholder="Any status"
          options={STATUS_OPTIONS}
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
        />
        <Button type="submit">Search</Button>
      </form>

      <Alert tone="success" className="mt-4">
        {notice}
      </Alert>
      <Alert tone="error" className="mt-4">
        {error}
      </Alert>

      {data?.pagination && (
        <p className="mt-4 text-sm text-gray-600">
          {data.pagination.total} user{data.pagination.total === 1 ? '' : 's'}
        </p>
      )}

      {loading && !data ? (
        <p className="mt-6 text-sm text-gray-600">Loading…</p>
      ) : items.length === 0 && !error ? (
        <div className="mt-6">
          <EmptyState title="No users found">Try other filters or a different search.</EmptyState>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {items.map((user) => (
            <UserRow key={user._id} user={user} onChanged={onChanged} />
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={data?.pagination?.totalPages} onChange={setPage} disabled={loading} />
    </main>
  );
}

/** One user: who they are, their state, and suspend / restore. */
function UserRow({ user, onChanged }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isAdmin = user.role === 'ADMIN';
  const suspended = !user.isActive;
  const org = user.ngoProfile?.orgName || user.donorProfile?.businessName;
  const kind = isAdmin ? 'Admin' : label(user.userType);
  const reasonOk = suspended || reason.trim().length >= MIN_REASON;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const text = reason.trim();
      const res = suspended ? await restoreUser(user._id, text || undefined) : await suspendUser(user._id, text);
      setOpen(false);
      setReason('');
      onChanged(`${org || user.name}: ${res.message}`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900">
            {org || user.name}
            <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">{kind}</span>
            <span
              className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                suspended ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-800'
              }`}
            >
              {suspended ? 'Suspended' : 'Active'}
            </span>
            {!isAdmin && user.verificationStatus !== 'VERIFIED' && (
              <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                {label(user.verificationStatus)}
              </span>
            )}
            {user.strikes > 0 && (
              <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                {user.strikes} no-show strike{user.strikes === 1 ? '' : 's'}
              </span>
            )}
          </p>
          <p className="mt-0.5 truncate text-sm text-gray-600">
            {org ? `${user.name} · ` : ''}
            {user.email}
            {user.phone ? ` · ${user.phone}` : ''}
          </p>
          <p className="mt-0.5 text-xs text-gray-500">Joined {formatDateTime(user.createdAt)}</p>
          {suspended && (
            <p className="mt-1 text-sm text-red-700">
              Suspended {formatDateTime(user.suspendedAt)}
              {user.suspendedBy ? '' : ' (automatically)'}
              {user.suspensionReason ? `: ${user.suspensionReason}` : ''}
            </p>
          )}
        </div>

        {!isAdmin && !open && (
          <Button variant={suspended ? 'secondary' : 'danger'} onClick={() => setOpen(true)}>
            {suspended ? 'Restore' : 'Suspend'}
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-4">
          <label htmlFor={`reason-${user._id}`} className="block text-sm font-medium text-gray-700">
            {suspended ? 'Note (optional)' : 'Reason (the user will see this)'}
          </label>
          <textarea
            id={`reason-${user._id}`}
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 sm:text-sm"
            placeholder={suspended ? 'e.g. Issue resolved after a call' : 'e.g. Repeated unsafe food reports'}
          />
          <Alert tone="error" className="mt-2">
            {error}
          </Alert>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              variant={suspended ? 'primary' : 'danger'}
              loading={busy}
              disabled={!reasonOk}
              onClick={submit}
            >
              {suspended ? 'Restore account' : 'Suspend account'}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
