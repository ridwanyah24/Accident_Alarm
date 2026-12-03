import React, { useState } from 'react';
import * as ApiContracts from '@accident-alarm/api-contracts';
import { api } from '../services/api';

interface AgencyManagementProps {
  agencies: ApiContracts.AgencyDto[];
  onChanged: () => Promise<void>;
}

const AGENCY_TYPE_LABELS: Record<ApiContracts.AgencyType, string> = {
  [ApiContracts.AgencyType.AMBULANCE]: 'Ambulance / EMS',
  [ApiContracts.AgencyType.POLICE]: 'Police',
  [ApiContracts.AgencyType.FIRE]: 'Fire & Rescue',
  [ApiContracts.AgencyType.ROAD_SAFETY]: 'Road Safety',
  [ApiContracts.AgencyType.DISASTER_MANAGEMENT]: 'Disaster Management',
  [ApiContracts.AgencyType.OTHER]: 'Other'
};

const EMPTY_FORM = {
  name: '',
  agencyType: ApiContracts.AgencyType.AMBULANCE,
  contactNumber: '',
  serviceAreaDescription: ''
};

export const AgencyManagement: React.FC<AgencyManagementProps> = ({ agencies, onChanged }) => {
  const [editing, setEditing] = useState<ApiContracts.AgencyDto | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setError(null);
    setEditing('new');
  };

  const openEdit = (agency: ApiContracts.AgencyDto) => {
    setForm({
      name: agency.name,
      agencyType: agency.agencyType,
      contactNumber: agency.contactNumber || '',
      serviceAreaDescription: agency.serviceAreaDescription || ''
    });
    setError(null);
    setEditing(agency);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    const payload = {
      name: form.name.trim(),
      agencyType: form.agencyType,
      contactNumber: form.contactNumber.trim() || null,
      serviceAreaDescription: form.serviceAreaDescription.trim() || null
    };
    try {
      if (editing === 'new') {
        await api.createAgency(payload);
      } else if (editing) {
        await api.updateAgency(editing.id, payload);
      }
      setEditing(null);
      await onChanged();
    } catch (err: any) {
      setError(err.message || 'Saving the agency failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleActive = async (agency: ApiContracts.AgencyDto) => {
    try {
      await api.updateAgency(agency.id, { isActive: !agency.isActive });
      await onChanged();
    } catch (err: any) {
      alert(`Failed to update agency: ${err.message}`);
    }
  };

  return (
    <section style={{ marginTop: '32px' }}>
      <div className="page-toolbar">
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800 }}>Response Agencies</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Only verified agencies should be added. Inactive agencies cannot receive new dispatch assignments.
          </p>
        </div>
        <button className="btn btn-primary" onClick={openCreate}>
          + Add Agency
        </button>
      </div>

      <div className="glass-panel table-scroll">
        <table className="data-table">
          <thead>
            <tr style={{ background: 'rgba(255, 255, 255, 0.04)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '12px 16px' }}>Agency</th>
              <th style={{ padding: '12px 16px' }}>Type</th>
              <th style={{ padding: '12px 16px' }}>Verified Contact</th>
              <th style={{ padding: '12px 16px' }}>Service Area</th>
              <th style={{ padding: '12px 16px' }}>Status</th>
              <th style={{ padding: '12px 16px' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {agencies.length === 0 && (
              <tr>
                <td colSpan={6} style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No agencies registered yet. Add one before inviting responders or dispatching incidents.
                </td>
              </tr>
            )}
            {agencies.map(a => (
              <tr key={a.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <td style={{ padding: '12px 16px', fontWeight: 600 }}>{a.name}</td>
                <td style={{ padding: '12px 16px' }}>{AGENCY_TYPE_LABELS[a.agencyType] || a.agencyType}</td>
                <td style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>{a.contactNumber || '—'}</td>
                <td style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>{a.serviceAreaDescription || '—'}</td>
                <td style={{ padding: '12px 16px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: a.isActive ? '#10b981' : '#ef4444' }}>
                    {a.isActive ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </td>
                <td style={{ padding: '12px 16px', display: 'flex', gap: '6px' }}>
                  <button className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '0.75rem' }} onClick={() => openEdit(a)}>
                    Edit
                  </button>
                  <button
                    className={`btn ${a.isActive ? 'btn-secondary' : 'btn-success'}`}
                    style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                    onClick={() => toggleActive(a)}
                  >
                    {a.isActive ? 'Deactivate' : 'Reactivate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                {editing === 'new' ? 'Add Response Agency' : `Edit ${editing.name}`}
              </h3>
              <button className="btn btn-secondary" style={{ padding: '4px 8px' }} onClick={() => setEditing(null)}>
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label" htmlFor="agency-name">Agency Name</label>
                  <input
                    id="agency-name"
                    type="text"
                    className="form-control"
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                    minLength={2}
                    maxLength={200}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="agency-type">Agency Type</label>
                  <select
                    id="agency-type"
                    className="form-control"
                    value={form.agencyType}
                    onChange={e => setForm({ ...form, agencyType: e.target.value as ApiContracts.AgencyType })}
                  >
                    {Object.values(ApiContracts.AgencyType).map(t => (
                      <option key={t} value={t}>{AGENCY_TYPE_LABELS[t]}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="agency-contact">Verified Contact Number (optional)</label>
                  <input
                    id="agency-contact"
                    type="tel"
                    className="form-control"
                    placeholder="Only enter a number confirmed with the agency"
                    value={form.contactNumber}
                    onChange={e => setForm({ ...form, contactNumber: e.target.value })}
                    pattern="\+?[0-9][0-9 \-]*"
                    maxLength={32}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="agency-area">Service Area (optional)</label>
                  <input
                    id="agency-area"
                    type="text"
                    className="form-control"
                    value={form.serviceAreaDescription}
                    onChange={e => setForm({ ...form, serviceAreaDescription: e.target.value })}
                    maxLength={500}
                  />
                </div>

                {error && <p className="form-error" role="alert">{error}</p>}
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)} disabled={isSubmitting}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? 'Saving...' : editing === 'new' ? 'Add Agency' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
