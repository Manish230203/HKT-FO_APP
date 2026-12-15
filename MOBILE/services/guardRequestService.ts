import api from './api';

export interface GuardAccessRequest {
  oid: number;
  request_type: string;
  existing_employee_oid?: number | null;
  emp_code: string;
  name: string;
  new_mobile: string;
  site: string;
  field_officer_oid?: number | null;
  field_officer_name?: string | null;
  id_photo_url: string;
  FO_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  Admin_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  created_at: string;
  designation_oid?: number | null;
  designation?: string | null;
}

export interface AssignmentClient {
  id: number | string;
  name: string;
  code?: string;
  branch_name?: string | null;
}

export interface AssignmentSite {
  id: number | string;
  name: string;
  client_id: number | string;
  client_name?: string;
  branch_name?: string | null;
}

export const getPendingGuardRequestsCount = async (): Promise<number> => {
  const res = await api.get('/guard-requests/pending-count');
  return Number(res.data?.count || 0);
};

export const getPendingGuardRequests = async (): Promise<GuardAccessRequest[]> => {
  const res = await api.get('/guard-requests/pending');
  return res.data?.requests || [];
};

export const getApprovedGuardRequests = async (): Promise<GuardAccessRequest[]> => {
  const res = await api.get('/guard-requests/approved');
  return res.data?.requests || [];
};

export const getGuardAssignmentClients = async (): Promise<AssignmentClient[]> => {
  const res = await api.get('/guard-requests/clients');
  return res.data?.clients || [];
};

export const getGuardAssignmentSites = async (clientId: number | string): Promise<AssignmentSite[]> => {
  const res = await api.get('/guard-requests/sites', {
    params: { client_id: clientId },
  });
  return res.data?.sites || [];
};

export const assignGuardRequest = async (
  requestOid: number | string,
  clientId: number | string,
  siteId: number | string
): Promise<{ success: boolean; message: string; request?: GuardAccessRequest }> => {
  const res = await api.post(`/guard-requests/${requestOid}/assign`, {
    client_id: Number(clientId),
    site_id: Number(siteId),
  });
  return res.data;
};
