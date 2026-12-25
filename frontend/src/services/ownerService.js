import api from './api'

export async function fetchOwnerStatistics(signal) {
  const { data: response } = await api.get('/analytics', { signal })
  const statistics = response?.data

  if (!Number.isInteger(statistics?.totalAdmins)) {
    throw new Error('Invalid analytics response')
  }

  const { totalOrganizations, activeOrganizations, totalAdmins } = statistics

  // The aggregation returns no organization counts when the collection is empty.
  if (totalOrganizations === undefined && activeOrganizations === undefined) {
    return { totalOrganizations: 0, activeOrganizations: 0, totalAdmins }
  }

  if (
    !Number.isInteger(totalOrganizations) ||
    !Number.isInteger(activeOrganizations)
  ) {
    throw new Error('Invalid organization counts')
  }

  return { totalOrganizations, activeOrganizations, totalAdmins }
}

export async function fetchRecentOrganizations(signal) {
  const { data: response } = await api.get('/analytics/get-all-orgs-data', {
    signal,
  })

  if (!Array.isArray(response?.data)) {
    throw new Error('Invalid recent organizations response')
  }

  return response.data
}

export async function fetchOrganizations(page, limit, signal) {
  const { data: response } = await api.get('/owner', {
    params: { skip: page, limit },
    signal,
  })
  if (!Array.isArray(response?.data))
    throw new Error('Invalid organizations response')
  return response.data
}

export async function fetchOwnerOrganizationPage(
  { page = 1, limit = 10, search, isActive, sortBy, sortOrder },
  signal,
) {
  const { data: response } = await api.get('/owner', {
    params: {
      page, limit,
      search: search || undefined,
      isActive: isActive === '' ? undefined : isActive,
      sortBy: sortBy || undefined,
      sortOrder: sortOrder || undefined,
    },
    signal,
  })
  const pagination = response?.pagination
  if (
    !Array.isArray(response?.data) ||
    !['page', 'limit', 'totalItems', 'totalPages'].every(
      (key) => Number.isSafeInteger(pagination?.[key]),
    ) ||
    typeof pagination?.hasNextPage !== 'boolean' ||
    typeof pagination?.hasPreviousPage !== 'boolean'
  ) {
    throw new Error('Invalid organization page response')
  }
  return response
}

export async function fetchOrganization(id, signal) {
  const { data: response } = await api.get(`/owner/${encodeURIComponent(id)}`, {
    signal,
  })
  if (!response?.data?._id) throw new Error('Invalid organization response')
  return response.data
}

export async function createOrganization(fields) {
  await api.post('/owner', fields)
}

export async function updateOrganization(id, fields) {
  await api.patch(`/owner/${encodeURIComponent(id)}`, fields)
}

export async function fetchOwnerAdministratorPage(params, signal) {
  const { data: response } = await api.get('/owner/admins', { params, signal })
  const pagination = response?.pagination
  if (
    !Array.isArray(response?.data) ||
    !['page', 'limit', 'totalItems', 'totalPages'].every(
      (key) => Number.isSafeInteger(pagination?.[key]),
    ) ||
    typeof pagination?.hasNextPage !== 'boolean' ||
    typeof pagination?.hasPreviousPage !== 'boolean'
  ) {
    throw new Error('Invalid administrator page response')
  }
  return response
}

export async function fetchAdministrators(organizationId, signal) {
  const { data: response } = await api.get(
    `/owner/organization/${encodeURIComponent(organizationId)}/admin`,
    { signal },
  )
  if (!Array.isArray(response?.data))
    throw new Error('Invalid administrators response')

  // The backend returns user documents. Keep credential fields out of UI state.
  return response.data.map(({ _id, name, email, isActive, createdAt }) => ({
    _id,
    name,
    email,
    isActive,
    createdAt,
  }))
}

export async function createAdministrator(organizationId, fields) {
  await api.post(
    `/owner/organization/${encodeURIComponent(organizationId)}/admin`,
    fields,
  )
}

export async function activateAdministrator(id) {
  await api.patch(`/owner/admin/${encodeURIComponent(id)}`)
}

export async function deactivateAdministrator(id) {
  await api.delete(`/owner/admin/${encodeURIComponent(id)}`)
}
