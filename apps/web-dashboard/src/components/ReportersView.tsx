import React, { useEffect, useState } from 'react';
import * as ApiContracts from '@accident-alarm/api-contracts';
import { api } from '../services/api';

/** Registered mobile-app users (reporters), with their emergency-contact and report counts. */
export const ReportersView: React.FC = () => {
  const [reporters, setReporters] = useState<ApiContracts.ReporterSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setReporters(await api.getReporters());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load app users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const withoutContacts = reporters.filter(r => r.contactCount === 0).length;

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <div className="page-toolbar">
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800 }}>Registered App Users</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Members of the public using the mobile app. Crash detection requires at least one emergency contact.
            {reporters.length > 0 && ` ${withoutContacts} of ${reporters.length} have no emergency contact yet.`}
          </p>
        </div>
        <button className="btn btn-secondary" onClick={load}>Refresh</button>
      </div>

      {error && <div className="sync-error-banner" role="alert">{error}</div>}

      <div className="glass-panel table-scroll">
        <table className="data-table">
          <thead>
            <tr style={{ background: 'rgba(255, 255, 255, 0.04)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '12px 16px' }}>Name</th>
              <th style={{ padding: '12px 16px' }}>Email</th>
              <th style={{ padding: '12px 16px' }}>Phone</th>
              <th style={{ padding: '12px 16px' }}>Emergency contacts</th>
              <th style={{ padding: '12px 16px' }}>Reports</th>
              <th style={{ padding: '12px 16px' }}>Status</th>
              <th style={{ padding: '12px 16px' }}>Registered</th>
            </tr>
          </thead>
          <tbody>
            {reporters.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  {loading ? 'Loading app users...' : 'No one has registered in the mobile app yet.'}
                </td>
              </tr>
            ) : (
              reporters.map(r => (
                <tr key={r.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 700 }}>{r.fullName}</td>
                  <td style={{ padding: '12px 16px' }}>{r.email}</td>
                  <td style={{ padding: '12px 16px', fontFamily: 'var(--font-mono)' }}>{r.phone || '-'}</td>
                  <td style={{ padding: '12px 16px', color: r.contactCount === 0 ? '#f59e0b' : 'inherit', fontWeight: 700 }}>
                    {r.contactCount === 0 ? 'None' : r.contactCount}
                  </td>
                  <td style={{ padding: '12px 16px' }}>{r.incidentCount}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <span className="badge-live">{r.accountStatus}</span>
                  </td>
                  <td style={{ padding: '12px 16px', color: 'var(--text-muted)' }}>
                    {new Date(r.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
